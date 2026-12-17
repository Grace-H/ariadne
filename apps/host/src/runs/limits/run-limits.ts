import {
  identityConnection,
  isFolderConnection,
  type AgentRun,
  type ConnectionId,
  type Identity,
  type RunHarness,
} from '@ariadne/contracts';
import type { IdentityStore } from '../../identities/store.ts';
import { projectIdentity } from '../../identities/store.ts';
import type { ProjectStore } from '../../projects.ts';
import { runConnection, type RunRow } from '../records/records.ts';
import { continueOn, isContinuing } from './continue-on.ts';
import { RunError } from '../run-error.ts';
import { agentRuns } from '../../db/schema.ts';
import { eq } from 'drizzle-orm';
import { LimitWaits, type LimitWaitsOptions } from './limit-waits.ts';
import { nextTool } from './next-tool.ts';
import { queuedOut } from './queued-out.ts';

/** How long a queued run that found no tool with room leaves it be. */
const NO_TOOL_MS = 60_000;

export interface RunLimitsOptions extends LimitWaitsOptions {
  projects: ProjectStore;
  identities: IdentityStore;
  /** A tool's name: "Codex". */
  harnessName: (harness: RunHarness) => string;
  /** Whether the run's agent is working or being set up. */
  working: (id: string) => boolean;
  /** Refuses to go on with a run that is settled or being settled. */
  refuse: (id: string) => void;
  /**
   * Whether a connection's tool is installed and signed in; without it
   * every tool counts as ready.
   */
  signedIn?: ((connection: ConnectionId) => Promise<boolean>) | undefined;
}

/**
 * What runs do about their plans' limits (#991): wait and resume
 * (`LimitWaits`), hold queued runs while their plan is out, and continue
 * on another tool or account, by hand or as the run's identity says
 * (`limits.policy`, #1054).
 */
export class RunLimits extends LimitWaits {
  readonly #options: RunLimitsOptions;
  /** Runs being looked at for another tool now, and queued ones not long ago. */
  readonly #looking = new Set<string>();
  readonly #noTool = new Map<string, number>();
  /** Runs the policy's note was said for, so it isn't said at every try. */
  readonly #told = new Set<string>();

  constructor(options: RunLimitsOptions) {
    super(options);
    this.#options = options;
  }

  /** Continues run `id` on `to`, with the user's `text` if any (#1053). */
  continueOn(
    id: string,
    to: ConnectionId,
    text?: string,
    because?: string,
  ): Promise<AgentRun> {
    const { refuse, records, identities, harnessName, working, send } =
      this.#options;
    refuse(id);
    return continueOn(
      {
        records,
        identities: () => identities.setup(),
        toolName: harnessName,
        working,
        send,
      },
      id,
      to,
      { text, because },
    );
  }

  /** A reply waits while the run is being carried to another tool. */
  override reply(id: string, text: string): Promise<AgentRun | undefined> {
    if (isContinuing(id))
      throw new RunError(
        'This run is moving to another tool. Reply in a moment.',
      );
    return super.reply(id, text);
  }

  override start(): void {
    super.start();
    this.#recheck();
  }

  /** Waiting runs are looked at again: a policy, order or sign-in may have changed. */
  override tick(): Promise<void> {
    this.#recheck();
    return super.tick();
  }

  #recheck(): void {
    const { db } = this.#options;
    const ids = db
      .select({ id: agentRuns.id })
      .from(agentRuns)
      .where(eq(agentRuns.status, 'limited'))
      .all();
    for (const { id } of ids) void this.#afterLimit(id);
  }

  /** A run's agent exited: it waits, or goes on as its identity says. */
  override ended(id: string): void {
    super.ended(id);
    void this.#afterLimit(id);
  }

  /** A run held at its start waits, or goes on as its identity says. */
  override hold(id: string, prompt: string): boolean {
    const held = super.hold(id, prompt);
    if (held) void this.#afterLimit(id);
    return held;
  }

  /**
   * Whether a queued run's plan is out now, so the queue holds it. An
   * identity that goes on with the next tool gets such a run moved to it.
   */
  queuedOut(id: string): boolean {
    const { records, projects, identities, out } = this.#options;
    const waitsOn = (connection: string) => this.waitsOn(connection);
    const held = queuedOut(
      { records, projects, identities, out: out(), waitsOn },
      id,
    );
    if (held) void this.#reroute(id);
    return held;
  }

  /** Whether the connection a queued run will start on is out of usage. */
  #isOut(row: RunRow, identity: Identity): boolean {
    const own =
      row.identityId === null
        ? identityConnection(identity, row.harness)
        : runConnection(row);
    return this.#options.out()?.of(own) !== undefined;
  }

  /** The identity a run works as: its own, or its project's. */
  #identityOf(row: RunRow): Identity {
    const { identities, projects } = this.#options;
    return row.identityId === null
      ? projectIdentity(identities, projects, row.projectId)
      : identities.resolve(row.identityId);
  }

  #next(identity: Identity, from: RunHarness) {
    const { out, signedIn } = this.#options;
    return nextTool(
      {
        isOut: (connection) => out()?.of(connection) !== undefined,
        ready: signedIn ?? (() => Promise.resolve(true)),
      },
      identity,
      from,
    );
  }

  /**
   * A run stopped by its limit: **Continue on the next tool** carries it on
   * the first tool of its identity's order that has room, **Ask me** says
   * what it can do, and both leave it waiting when nothing is left.
   */
  async #afterLimit(id: string): Promise<void> {
    const { records, harnessName } = this.#options;
    if (this.#looking.has(id) || !records.exists(id) || this.#options.closed())
      return;
    const first = records.require(id);
    if (first.status !== 'limited' || first.where === 'cloud') return;
    const identity = this.#identityOf(first);
    const { policy } = identity.limits;
    if (policy === 'wait') return;
    const tool = harnessName(first.harness);
    // Said once, not again at each try that finds the plan still out.
    const firstTime = !this.#told.has(id);
    const tell = (text: string) => {
      this.#told.add(id);
      for (const old of [...this.#told].slice(0, -200)) this.#told.delete(old);
      records.note(id, text);
    };
    if (policy === 'ask') {
      if (firstTime)
        tell(
          `${tool} is out of usage. Use Continue on… to go on with another tool, or leave it to resume when the plan resets.`,
        );
      return;
    }
    this.#looking.add(id);
    try {
      const target = await this.#next(identity, first.harness);
      if (target === undefined) {
        if (firstTime)
          tell(
            `${tool} is out of usage, and no other tool in ${identity.name}’s order has room, so this run waits.`,
          );
        return;
      }
      // Looked at again: the user may have stopped or resumed it meanwhile.
      if (records.require(id).status !== 'limited') return;
      await this.continueOn(
        id,
        target.connection,
        undefined,
        `${tool} is out of usage`,
      ).catch((error: unknown) => {
        console.warn('[runs] could not continue on the next tool', error);
        if (records.exists(id) && records.require(id).status === 'limited')
          tell(
            `Could not continue on ${harnessName(target.harness)}: ${error instanceof Error ? error.message : 'it did not start'}. This run waits.`,
          );
      });
    } finally {
      this.#looking.delete(id);
    }
  }

  /**
   * A queued run whose tool is out starts on the next tool of its
   * identity's order instead, when the identity says so.
   */
  async #reroute(id: string): Promise<void> {
    const { records, harnessName, pump, now } = this.#options;
    const at = now().getTime();
    const tried = this.#noTool.get(id);
    if (
      this.#looking.has(id) ||
      (tried !== undefined && at - tried < NO_TOOL_MS)
    )
      return;
    if (this.#options.closed() || this.#options.working(id)) return;
    this.#looking.add(id);
    try {
      const row = records.require(id);
      const identity = this.#identityOf(row);
      if (identity.limits.policy !== 'next') return;
      // Held only because runs ahead of it wait: its own plan has room.
      if (!this.#isOut(row, identity)) return;
      const target = await this.#next(identity, row.harness);
      if (target === undefined) {
        this.#noTool.delete(id);
        this.#noTool.set(id, at);
        // Bounded: ids of runs long gone go first.
        for (const old of [...this.#noTool.keys()].slice(0, -50))
          this.#noTool.delete(old);
        return;
      }
      const fresh = records.require(id);
      if (fresh.status !== 'queued' || fresh.sessionId !== null) return;
      const tool = harnessName(fresh.harness);
      records.update(id, {
        harness: target.harness,
        model: null,
        ...(fresh.identityId === null
          ? {}
          : {
              connection: isFolderConnection(target.connection)
                ? target.connection
                : null,
            }),
      });
      this.#noTool.delete(id);
      records.note(
        id,
        `Queued on ${harnessName(target.harness)} because ${tool} is out of usage.`,
      );
      records.announce(id);
      pump();
    } catch (error) {
      console.warn('[runs] could not move a queued run', error);
    } finally {
      this.#looking.delete(id);
    }
  }
}
