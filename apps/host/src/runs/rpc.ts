import type { RpcMethodName } from '@ariadne/contracts';
import { join } from 'node:path';
import type { HostContext, HostFeature } from '../host-feature.ts';
import type { RpcHandlers } from '../rpc.ts';
import { findProgram } from '../git.ts';
import type { Ask } from '../confirmations/confirmations.ts';
import { makePlanTasks } from './plan-tasks.ts';
import { RunSearch } from './records/search.ts';
import type { RunFinder } from './mcp.ts';
import { summarizeRuns } from './records/summary.ts';
import { RunActivities } from './activity.ts';
import { AgentRuns } from './runs.ts';
import { connectionAccess } from '../ai/connections.ts';
import { connectionReady } from '../ai/connection-ready.ts';

type RunMethod = Extract<RpcMethodName, `runs.${string}`>;

/**
 * The Claude Code stand-ins, with how to tell which tools can take over
 * when an identity's plan runs out (#1054).
 */
function withSignedIn({
  db,
  workspace,
  claude,
}: Pick<HostContext, 'db' | 'workspace' | 'claude'>) {
  return {
    ...claude,
    signedIn: connectionReady(
      connectionAccess(db, claude),
      workspace.connections,
    ),
  };
}

/** The runs feature, with what other features take from it. */
type RunFeature = HostFeature<Exclude<RunMethod, 'runs.attention'>> & {
  agentRuns: AgentRuns;
  agentTools: { runSearch: RunFinder };
};

/**
 * Claude Code, Codex and ACP runs in the user's project folders. Also
 * hands out the runs themselves, for features that start them.
 */
export function runFeature(
  {
    db,
    workspace,
    clients,
    tracker,
    agentKeys,
    claude,
    dataFolder,
  }: HostContext,
  ask?: Ask,
): RunFeature {
  // Found at start: a run's credential helper names `gh` by its path.
  void findProgram('gh');
  const agentRuns = new AgentRuns({
    db,
    projects: workspace.projects,
    tasks: workspace.tasks,
    tracker,
    // Queued runs' worktrees live in the workspace; none in memory (tests).
    ...(dataFolder === undefined
      ? {}
      : { worktrees: join(dataFolder, 'worktrees') }),
    connections: workspace.connections,
    identities: workspace.identities,
    dataFolder,
    agentKeys,
    usage: workspace.usage,
    instructions: (projectId) => workspace.instructions.forRun(projectId),
    memories: (projectId) => workspace.projectMemory.forPrompt(projectId),
    sharedFolders: workspace.sharedFolders,
    ...withSignedIn({ db, workspace, claude }),
  });
  // Run changes go to every client, the one that asked too, since runs
  // change on their own and its other windows share its connection. Events
  // within a run only go to clients that follow it.
  const activities = new RunActivities();
  const stopActivity = activities.follow({
    pages: workspace.pages,
    runs: agentRuns,
    clients,
  });
  agentRuns.onChange((change) => {
    if (change.kind === 'removed') {
      clients.broadcast({
        type: 'event',
        event: 'runs.removed',
        data: { id: change.runId },
      });
      return;
    }
    if (change.kind === 'run') {
      clients.broadcast({
        type: 'event',
        event: 'runs.changed',
        data: { run: change.run },
      });
      return;
    }
    clients.broadcast(
      {
        type: 'event',
        event: 'run.events',
        data: {
          runId: change.runId,
          events: change.events,
          files: change.files,
        },
      },
      (connection) => connection.watchingRuns.has(change.runId),
    );
  });
  agentRuns.commands.changed = (runId, last) =>
    clients.broadcast(
      { type: 'event', event: 'run.command', data: { runId, last } },
      (connection) => connection.watchingRuns.has(runId),
    );
  const search = new RunSearch(db);
  return {
    agentRuns,
    handlers: {
      ...runHandlers(agentRuns),
      'runs.setCopyDays': ({ days }) => {
        const data = { days: agentRuns.copies.setDays(days) };
        clients.broadcast({
          type: 'event',
          event: 'runs.copyDaysChanged',
          data,
        });
        return data;
      },
      'runs.search': (params) => search.search(params),
      'runs.activity': () => activities.list(),
      'runs.summary': ({ projectId }) =>
        summarizeRuns(db, (id) => agentRuns.get(id).pending, projectId),
      'runs.makeTasks': (params, connection) => ({
        tasks: makePlanTasks(
          { db, runs: agentRuns, tasks: workspace.tasks },
          params,
          connection,
        ),
      }),
      'runs.watch': ({ ids }, connection) => {
        connection.watchingRuns = new Set(ids);
        return { watching: connection.watchingRuns.size };
      },
    },
    // Working runs become interrupted; a reply resumes them later.
    close: () => {
      stopActivity();
      return agentRuns.close();
    },
    agentTools: {
      runSearch: {
        search: (params) => search.search(params),
        sender: agentRuns,
        waitOf: (id) => agentRuns.get(id).limitWait,
        resumer: agentRuns.limits,
        copies: agentRuns.copies,
        ...(ask ? { ask } : {}),
      },
    },
  };
}

/**
 * `runs.watch` keeps state on the connection, `runs.search` reads the
 * index, `runs.summary` counts runs, `runs.activity` says where working runs are and `runs.makeTasks` makes tasks, so `runFeature` answers them.
 * `runs.attention` follows Needs you, which answers it.
 */
type RunStoreMethod = Exclude<
  RunMethod,
  | 'runs.setCopyDays'
  | 'runs.watch'
  | 'runs.search'
  | 'runs.summary'
  | 'runs.makeTasks'
  | 'runs.activity'
  | 'runs.attention'
>;

/** The `runs.*` RPC methods: thin adapters over agent runs. */
function runHandlers<C>(
  agentRuns: AgentRuns,
): Pick<RpcHandlers<C>, RunStoreMethod> {
  return {
    'runs.list': (filter) => agentRuns.list(filter),
    'runs.get': ({ id, after, before }) => agentRuns.read(id, after, before),
    'runs.models': async ({ harness, connection }) => {
      const { models, unverified } = await agentRuns.modelLists.on(
        harness,
        connection,
      );
      return { models, ...(unverified ? { unverified } : {}) };
    },
    'runs.start': (params) => agentRuns.start(params),
    'runs.cloudReadiness': ({ projectId, folder }) =>
      agentRuns.cloudReadiness(projectId, folder),
    'runs.cloudContext': ({ projectId, harness }) =>
      agentRuns.cloudContext(projectId, harness),
    'runs.approveCloudContext': ({ projectId, harness, sources }) =>
      agentRuns.approveCloudContext(projectId, harness, sources),
    'runs.pushForCloud': ({ projectId, folder, identityId }) =>
      agentRuns.pushForCloud(projectId, folder, identityId),
    'runs.folderMissing': ({ id }) => agentRuns.folders.missing(id),
    'runs.findFolder': ({ id, previous, folder }) =>
      agentRuns.folders.find(id, previous, folder),
    'runs.removeMissing': async ({ id, previous }) => {
      await agentRuns.folders.removeMissing(id, previous);
      return { removed: id };
    },
    'runs.reply': ({ id, text }) => agentRuns.reply(id, text),
    'runs.resumeNow': ({ id }) => agentRuns.limits.resumeNow(id),
    'runs.continueOn': ({ id, connection, text }) =>
      agentRuns.limits.continueOn(id, connection, text),
    'runs.sendInstructions': ({ id }) => agentRuns.sendInstructions(id),
    'runs.dismissInstructions': ({ id, digest }) =>
      agentRuns.dismissInstructions(id, digest),
    'runs.stop': ({ id }) => agentRuns.stop(id),
    'runs.workingCopies': (params) => agentRuns.copies.list(params),
    'runs.removeCopy': async ({ id, confirmLocal }) => {
      await agentRuns.copies.remove(id, confirmLocal ? 'local' : 'clean');
      return { removed: id };
    },
    'runs.commands': ({ id }) => agentRuns.commands.list(id),
    'runs.startCommand': ({ id, name }) => agentRuns.commands.start(id, name),
    'runs.stopCommand': ({ id, token }) => agentRuns.commands.stop(id, token),
    'runs.review': ({ id }) => agentRuns.review(id),
    'runs.accept': ({ id, pullRequest }) => agentRuns.accept(id, pullRequest),
    'runs.discard': ({ id }) => agentRuns.discard(id),
    'runs.keep': ({ id }) => agentRuns.keep(id),
    'runs.retrySetup': ({ id }) => agentRuns.retrySetup(id),
    'runs.queueLimit': () => ({ limit: agentRuns.queueLimit() }),
    'runs.setQueueLimit': ({ limit }) => ({
      limit: agentRuns.setQueueLimit(limit),
    }),
    'runs.answer': ({ id, requestId, allow, message }) => ({
      answered: agentRuns.answer(id, requestId, allow, message),
    }),
  };
}
