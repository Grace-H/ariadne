import {
  cloudAllowed,
  hasCloud,
  type CloudContext,
  type CloudHarness as CloudAgent,
  type CloudSource,
  type AgentRun,
  type CloudReadiness,
  type RunEvent,
  type RunFile,
  type RunHarness,
  type RunModel,
  type RunReviewDetails,
} from '@ariadne/contracts';
import { randomUUID } from 'node:crypto';
import type { ProjectStore } from '../projects.ts';
import type { TaskStore } from '../tasks/store.ts';
import type { RunQuery } from '../claude-code/claude-code.ts';
import { RunQueue } from './queue/queue.ts';
import {
  checkStart,
  newRunRow,
  type RunMade,
  type StartRun,
} from './start-run.ts';
import { RunRecords, type RunChange, type RunRow } from './records/records.ts';
import { WorkingCopies } from './working-copies.ts';
import { ReviewCommands } from './review/commands.ts';
import { RunReview } from './review/review.ts';
import { RunError } from './run-error.ts';
import { runHarnesses, type RunHarnesses } from './harness/run-harnesses.ts';
import { CloudReturns } from './cloud/returns.ts';
import { ModelLists } from './harness/model-lists.ts';
import {
  checkCloudStart,
  type CloudBase,
  CLOUD_NOT_ALLOWED,
  cloudReadiness,
  pushForCloud,
} from './cloud/readiness.ts';
import type { Harness } from './harness/harness.ts';
import {
  checkFolder,
  folderFor,
  NO_SHARED,
  RunFolders,
  refuseArchived,
} from './folders/folders.ts';
import { Sessions } from './session/session.ts';
import { NO_MEMORIES, type InstructionsOf } from './session/session-text.ts';
import { CloudConsents } from './cloud/context-consent.ts';
import {
  dismissInstructions,
  sendInstructions,
} from './session/send-instructions.ts';
import type { AgentRunsOptions } from './agent-runs-options.ts';
import type { AgentKeys } from '../agent-keys.ts';
import type { IdentityStore } from '../identities/store.ts';
import { assignIdentity, projectGitAs } from './assign-identity.ts';
import { runKey } from './run-key.ts';
import { RunLimits } from './limits/run-limits.ts';
import { pushAs, readGitAs } from '../identities/git-as.ts';
import type { ConnectionFinder } from '../ai/sign-in-folder.ts';
import { gitEnvOf, runEnvOf } from './run-env.ts';

export type { RunChange, RunQuery };
export type { StartRun } from './start-run.ts';

/**
 * Agent runs (Claude Code, Codex or an ACP agent) in project folders. The host owns them: they keep going
 * when windows close, count as agent work so an update waits for them, and
 * are stored with every message so they can be read back. A run that was
 * working when the host stopped becomes `interrupted`; a reply resumes its
 * agent's session.
 */
export class AgentRuns {
  readonly #projects: ProjectStore;
  readonly #tasks: TaskStore;
  readonly #now: () => Date;
  readonly #records: RunRecords;
  readonly #sessions: Sessions;
  readonly #queue: RunQueue;
  readonly #review: RunReview;
  readonly folders: RunFolders;
  readonly copies: WorkingCopies;
  readonly #harnesses: Record<RunHarness, Harness>;
  readonly #cloud: RunHarnesses['cloud'];
  readonly #returns: CloudReturns;
  readonly #connections: ConnectionFinder;
  readonly #identities: IdentityStore;
  readonly #dataFolder: string | undefined;
  readonly #agentKeys: AgentKeys | undefined;
  readonly modelLists: ModelLists;
  readonly #instructionsOf: InstructionsOf;
  readonly #consents: CloudConsents;
  readonly #shared: NonNullable<AgentRunsOptions['sharedFolders']>;
  /** Runs waiting for their plan's limit, resumed when it resets (#1052). */
  readonly limits: RunLimits;
  #closed = false;

  constructor(options: AgentRunsOptions) {
    const {
      db,
      projects,
      tasks,
      tracker,
      now = () => new Date(),
      worktrees,
      connections,
      identities,
      dataFolder,
      agentKeys,
      shutdownWaitMs,
      usage,
      instructions,
      memories,
      sharedFolders = NO_SHARED,
      limitTimers,
      signedIn,
    } = options;
    this.#dataFolder = dataFolder;
    this.#shared = sharedFolders;
    this.#agentKeys = agentKeys;
    this.#connections = connections;
    this.#identities = identities;
    this.#projects = projects;
    this.#tasks = tasks;
    this.#now = now;
    this.#instructionsOf = instructions ?? (() => undefined);
    this.#consents = new CloudConsents(db, {
      instructionsOf: this.#instructionsOf,
      memoriesOf: memories ?? NO_MEMORIES,
    });
    this.#records = new RunRecords({
      db,
      now,
      pendingOf: (id) => this.#sessions.pending(id),
    });
    const harnesses = runHarnesses(options);
    this.#cloud = harnesses.cloud;
    this.#harnesses = harnesses.computer;
    this.modelLists = new ModelLists(this.#harnesses, this.#connections);
    this.#sessions = new Sessions({
      records: this.#records,
      tracker,
      harnessOf: (row) =>
        row.where === 'cloud' && hasCloud(row.harness)
          ? this.#cloud[row.harness]
          : this.#harnesses[row.harness],
      now,
      closed: () => this.#closed,
      onEnd: (id) => (this.limits.ended(id), this.#queue.pump()),
      envOf: (row) => runEnvOf(this.#connections, dataFolder, row),
      namesIdentities: () => this.#identities.setup().identities.length > 1,
      mcpOf: (row) =>
        this.#agentKeys &&
        runKey({ keys: this.#agentKeys, identities: this.#identities }, row),
      shutdownWaitMs,
      usage,
      instructions: this.#instructionsOf,
      memories,
      approvedOf: (row) => this.#approvedOf(row),
      sharedOf: (projectId) => sharedFolders.forRun(projectId),
    });
    this.#queue = new RunQueue({
      db,
      records: this.#records,
      sessions: this.#sessions,
      projects,
      now,
      closed: () => this.#closed,
      worktrees,
      shared: sharedFolders,
      assignIdentity: (id) => this.#assignIdentity(id),
      isOut: (id) => this.limits.queuedOut(id),
      onHeld: () => this.limits.schedule(),
    });
    this.limits = this.#makeLimits({
      db,
      now,
      usage,
      timers: limitTimers,
      signedIn,
    });
    this.#review = new RunReview({
      check: (row) => checkFolder(this.#projects, row, this.#shared),
      worktrees,
      records: this.#records,
      gitEnvOf: (row) => gitEnvOf(dataFolder, readGitAs(row.gitAs)),
      working: (id) => this.#sessions.isLive(id) || this.#queue.isStarting(id),
    });
    this.folders = this.#runFolders();
    this.copies = new WorkingCopies({
      db,
      records: this.#records,
      review: this.#review,
      now,
      worktrees,
    });
    this.#returns = new CloudReturns({
      db,
      records: this.#records,
      now,
      worktrees,
      gitEnvOf: (row) => gitEnvOf(dataFolder, readGitAs(row.gitAs)),
      busy: (id) => this.#sessions.isLive(id) || this.#review.isSettling(id),
      closed: () => this.#closed,
    });
    this.#sessions.interruptStale();
    this.limits.start();
    queueMicrotask(() => this.#queue.pump());
  }

  onChange(listener: (change: RunChange) => void): () => void {
    return this.#records.onChange(listener);
  }

  /** Runs, newest first, of one project or task when given. */
  list(
    filter: {
      projectId?: string | undefined;
      taskId?: string | undefined;
    } = {},
  ): AgentRun[] {
    return this.#records.list(filter);
  }

  /** The runs that wait on the user; failures only after `failedAfter`. */
  needingUser = (failedAfter: string): AgentRun[] =>
    this.#records.needingUser(failedAfter);
  /** Up to `limit` runs that stopped working after `since`, latest first. */
  endedSince = (since: string, limit: number): AgentRun[] =>
    this.#records.endedSince(since, limit);
  get = (id: string): AgentRun => this.#records.get(id);

  /** Shows a note the run's agent saved to project memory (#1076). */
  remembered(id: string, note: { id: string; text: string }): void {
    this.#records.append(id, [
      { kind: 'remembered', noteId: note.id, text: note.text },
    ]);
  }

  /** A run's events after `after` (or before `before`) a page at a time. */
  read(
    id: string,
    after = 0,
    before?: number,
  ): { run: AgentRun; events: RunEvent[]; more: boolean; files: RunFile[] } {
    return this.#records.read(id, after, before);
  }

  /** The models a harness offers, its default first. */
  async models(harness: RunHarness): Promise<RunModel[]> {
    return (await this.modelLists.on(harness)).models;
  }

  /** Lists them again next time: that sign-in's tool signed in or out. */
  forgetModels(harness: RunHarness, connection?: string): void {
    this.modelLists.forget(harness, connection);
  }

  /**
   * Starts an agent in one of the project's folders. With `holdWhileOut`
   * (a schedule's run), a plan out of usage makes it wait for the reset.
   */
  async start(params: StartRun, holdWhileOut = false): Promise<AgentRun> {
    this.#refuseIfClosed();
    checkStart(params);
    const folder = await folderFor(
      this.#projects,
      params.projectId,
      params.folder,
      this.#shared,
    );
    this.#refuseIfClosed();
    if (params.taskId !== undefined) {
      // A run belongs with its task: the task's list and its project's home.
      const task = this.#tasks.get(params.taskId);
      if (task.projectId !== null && task.projectId !== params.projectId)
        throw new RunError('The task is in another project');
    }
    let cloudBase: CloudBase | undefined;
    if (params.where === 'cloud') {
      cloudBase = await checkCloudStart(
        params,
        this.#projects.get(params.projectId),
        folder,
      );
      this.#refuseIfClosed();
    }
    if (params.queue) {
      await this.#queue.checkFolder(folder);
      this.#refuseIfClosed();
    }
    const id = randomUUID();
    const partner = params.alsoRun ? randomUUID() : null;
    this.#insert(id, params, { folder, pairedWith: partner, cloudBase });
    if (params.alsoRun && partner !== null)
      this.#insert(
        partner,
        {
          ...params,
          harness: params.alsoRun.harness,
          model: params.alsoRun.model,
          alsoRun: undefined,
        },
        { folder, pairedWith: id },
      );
    this.#records.appendPrompt(id, params);
    if (partner !== null) this.#records.appendPrompt(partner, params);
    if (params.queue) {
      const run = this.#records.announce(id);
      if (partner !== null) this.#records.announce(partner);
      this.#queue.pump();
      return run;
    }
    this.#assignIdentity(id);
    if (holdWhileOut && this.limits.hold(id, params.prompt))
      return this.#records.announce(id);
    this.#sessions.launch(this.#records.require(id), params);
    return this.#records.announce(id);
  }

  /** Looks once for work that open cloud runs pushed to GitHub. */
  checkCloud(): Promise<void> {
    return this.#returns.check();
  }

  /** The sources the run's project approved its agent's cloud runs to be told. */
  #approvedOf(row: RunRow): ReadonlySet<CloudSource> {
    if (row.projectId === null || !hasCloud(row.harness)) return new Set();
    return new Set(this.#consents.approved(row.projectId, row.harness) ?? []);
  }

  /** What a project's cloud runs of `harness` would send, and what was approved. */
  cloudContext(projectId: string, harness: CloudAgent): CloudContext {
    return this.#consents.context(this.#projects.get(projectId).id, harness);
  }

  /** Approves `sources` for the project's cloud runs of `harness`. */
  approveCloudContext(
    projectId: string,
    harness: CloudAgent,
    sources: readonly CloudSource[],
  ): CloudContext {
    this.#consents.approve(this.#projects.get(projectId).id, harness, sources);
    return this.cloudContext(projectId, harness);
  }

  /** Whether a run in the project's folder can go to the cloud. */
  async cloudReadiness(
    projectId: string,
    folder?: string,
  ): Promise<CloudReadiness> {
    return cloudReadiness(await folderFor(this.#projects, projectId, folder));
  }

  /** Pushes the folder's branch as the run's identity, for a cloud run. */
  async pushForCloud(
    projectId: string,
    folder?: string,
    identityId?: string,
  ): Promise<CloudReadiness> {
    const path = await folderFor(this.#projects, projectId, folder);
    const as = projectGitAs(
      this.#identities,
      this.#projects,
      projectId,
      identityId,
    );
    return pushForCloud(path, pushAs(as, gitEnvOf(this.#dataFolder, as)));
  }

  /** How many queued runs work at the same time. */
  queueLimit = (): number => this.#queue.limit();
  setQueueLimit = (limit: number): number => this.#queue.setLimit(limit);

  /** A queued run's changes, its summary and its last test output. */
  review = (id: string): Promise<RunReviewDetails> => this.#review.review(id);
  /** Accepts a queued run's work; with `pullRequest`, opens one for it. */
  accept = (id: string, pullRequest: boolean): Promise<AgentRun> =>
    this.#review.accept(id, pullRequest);
  /** Throws a queued run's work away: its worktree and its branch. */
  discard = (id: string): Promise<AgentRun> => this.#review.discard(id);
  /** Keeps one run of a pair and discards the other's work. */
  keep = (id: string): Promise<AgentRun> => this.#review.keep(id);

  /**
   * Sends a reply. A working run gets it as its next message, and pending
   * permission requests are declined so Claude reads it; any other run
   * resumes its session with it. With `note`, its stream shows that instead.
   */
  async reply(id: string, text: string, note?: string): Promise<AgentRun> {
    this.#refuseReply(id);
    // A reply to a run waiting for its limit waits with it (#1052).
    if (note === undefined) {
      const waited = await this.limits.reply(id, text);
      if (waited) return waited;
    }
    return this.#send(id, text, note);
  }

  async #send(id: string, text: string, note?: string): Promise<AgentRun> {
    this.#refuseReply(id);
    const original = this.#records.require(id);
    // A working agent has its folder open: only a resume needs it there.
    if (!this.#sessions.isLive(id))
      await checkFolder(this.#projects, original, this.#shared);
    this.#refuseReply(id);
    if (await this.#sessions.send(id, text, note)) return this.get(id);
    this.#refuseReply(id);
    // A queued run goes back through the queue: sent back for changes.
    const now = this.#records.require(id);
    refuseArchived(this.#projects, now.projectId);
    if (now.folder !== original.folder)
      throw new RunError('This run’s folder has changed.');
    if (now.branch !== null && now.where !== 'cloud')
      return this.#queue.requeue(id, text, note);
    if (this.#sessions.isLive(id)) return this.#send(id, text, note); // Another reply won.
    this.#records.update(id, { status: 'running', error: null, endedAt: null });
    this.#records.append(id, [
      note === undefined
        ? { kind: 'user', text }
        : { kind: 'note', text: note },
    ]);
    this.#sessions.launch(
      this.#records.require(id),
      { prompt: text },
      now.sessionId ?? undefined,
    );
    return this.#records.announce(id);
  }

  /** Project commands run in a run's working copy under review. */
  get commands(): ReviewCommands {
    return this.#review.commands;
  }

  /** Sends a working run its project's instructions as they are now. */
  sendInstructions(id: string): Promise<AgentRun> {
    this.#refuseIfClosed();
    return sendInstructions(
      {
        records: this.#records,
        sessions: this.#sessions,
        instructionsOf: this.#instructionsOf,
        approvedOf: (row) => this.#approvedOf(row),
        now: this.#now,
        reply: (run, text, note) => this.reply(run, text, note),
      },
      id,
    );
  }

  /** Stops run `id` offering to send instructions changed to `digest`. */
  dismissInstructions(id: string, digest: string | null): AgentRun {
    return dismissInstructions(this.#records, id, digest);
  }

  /** Refuses a reply to work already settled or being settled. */
  #refuseReply(id: string): void {
    this.commands.requireIdle(id);
    this.#refuseIfClosed();
    const row = this.#records.require(id);
    if (row.review === 'accepted' || row.review === 'discarded')
      throw new RunError(
        `This run’s work was already ${row.review}. Start a new run to go on.`,
      );
    if (this.#review.isSettling(id))
      throw new RunError('This run’s work is being accepted or discarded');
    if (
      row.where === 'cloud' &&
      (row.projectId === null ||
        !hasCloud(row.harness) ||
        !cloudAllowed(this.#projects.get(row.projectId), row.harness))
    )
      throw new RunError(CLOUD_NOT_ALLOWED);
  }

  retrySetup = (id: string): AgentRun => this.#queue.retrySetup(id);

  /** Stops a run, leaves the queue, or stops tracking a cloud run. */
  async stop(id: string): Promise<AgentRun> {
    const row = this.#records.require(id);
    if (row.status === 'queued') return this.#queue.withdraw(row);
    if (row.status === 'cloud') return this.#returns.detach(row);
    if (row.status === 'limited') return this.limits.stop(id) ?? this.get(id);
    await this.#sessions.stop(id);
    return this.get(id);
  }

  /** Answers a permission request. False when it was no longer waiting. */
  answer(
    id: string,
    requestId: string,
    allow: boolean,
    message?: string,
  ): boolean {
    this.#records.require(id);
    return this.#sessions.answer(id, requestId, { allow, message });
  }

  /**
   * Ends every working run for shutdown: each becomes `interrupted`, and a
   * reply later resumes it. Waits a little for Claude Code to exit.
   */
  async close(): Promise<void> {
    this.#closed = true;
    this.limits.close();
    this.commands.close();
    this.#queue.stop();
    await this.copies.stop();
    await this.#returns.stop();
    await this.#sessions.close();
  }

  /** Stores a new run, queued or about to start, maybe one of a pair. */
  #insert(id: string, params: StartRun, made: RunMade): void {
    const row = newRunRow(id, params, made, this.#now());
    if (params.identityId !== undefined)
      row.identityName = this.#identities.require(params.identityId).name;
    this.#records.insert(row, params);
  }

  /** Who a run works as, recorded when it first starts. */
  #runFolders(): RunFolders {
    return new RunFolders(
      this.#records,
      this.#projects,
      this.#shared,
      (id) =>
        this.#sessions.isLive(id) ||
        this.#queue.isStarting(id) ||
        this.#review.isSettling(id),
    );
  }

  /** Waits for limits, holds queued runs, continues elsewhere (#991). */
  #makeLimits(options: {
    db: AgentRunsOptions['db'];
    now: () => Date;
    usage: AgentRunsOptions['usage'];
    timers: AgentRunsOptions['limitTimers'];
    signedIn: AgentRunsOptions['signedIn'];
  }): RunLimits {
    const { usage } = options;
    const harnessName = (harness: RunHarness) => this.#harnesses[harness].name;
    return new RunLimits({
      ...options,
      records: this.#records,
      projects: this.#projects,
      identities: this.#identities,
      out: () => usage?.limits.out,
      toolName: (row) => harnessName(row.harness),
      harnessName,
      send: (id, text, note) => this.#send(id, text, note),
      pump: () => this.#queue.pump(),
      held: () => this.#queue.held(),
      closed: () => this.#closed,
      working: (id) => this.#sessions.isLive(id) || this.#queue.isStarting(id),
      refuse: (id) => this.#refuseReply(id),
    });
  }

  #assignIdentity(id: string): void {
    assignIdentity(this.#records, this.#projects, this.#identities, id);
  }

  #refuseIfClosed(): void {
    if (this.#closed) throw new RunError('The host is shutting down');
  }
}
