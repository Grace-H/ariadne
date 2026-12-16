import type {
  BranchStart,
  ProjectRepositoryStates,
  SetupResult,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { followHost, type FollowHostApi } from '../follow-host.ts';
import { latestAnswerPer } from '../latest-answer.ts';

/**
 * Each project's repositories as they are on disk (#1080): branch, default
 * branch, behind and ahead, changes not committed. Read when a view asks and
 * again when the host says one changed; branches that change outside
 * Ariadne show on the next look.
 */
export interface RepositoryStateFollower {
  /** As last heard, or undefined until the host answered for it. */
  get(projectId: string): ProjectRepositoryStates | undefined;
  /** Asks the host for the project's repositories, read afresh. */
  load(projectId: string): Promise<void>;
  /** Called with each answer heard. Returns an unsubscribe. */
  onChange(listener: (state: ProjectRepositoryStates) => void): () => void;
  /** Fetches the repository at `root` from its remote; settles once done. */
  fetch(projectId: string, root: string): Promise<void>;
  /** Sets where new branches start in the repository at `root`. */
  setBranchStart(
    projectId: string,
    root: string,
    start: BranchStart,
  ): Promise<void>;
  /** Sets the setup command (null for none) and the files copied into run copies. */
  setSetup(
    projectId: string,
    root: string,
    change: { command?: string | null; copy?: string[] },
  ): Promise<void>;
  /** Runs the repository's setup command now; settles with what it printed. */
  runSetup(projectId: string, root: string): Promise<SetupResult>;
}

export function followRepositoryStates(
  api: FollowHostApi & Pick<AriadneBridge, 'call'>,
  onError: (error: unknown) => void,
): RepositoryStateFollower {
  const known = new Map<string, ProjectRepositoryStates>();
  const listeners = new Set<(state: ProjectRepositoryStates) => void>();
  const loads = latestAnswerPer<string>();

  function take(state: ProjectRepositoryStates): void {
    known.set(state.projectId, state);
    for (const listener of listeners) listener(state);
  }

  async function load(projectId: string): Promise<void> {
    const asked = loads.ask(projectId);
    const state = await api.call('repositories.state', { projectId });
    if (!asked.stale()) take(state);
  }

  api.onHostEvent((event) => {
    if (event.event !== 'repositories.state') return;
    // The event only says it changed: read it, newer than any answer on its way.
    const { projectId } = event.data;
    if (!known.has(projectId)) return;
    load(projectId).catch(onError);
  });
  followHost(api, {
    load: () => {
      for (const projectId of known.keys())
        // A failed look keeps what was last heard; the next event or
        // return to the window looks again.
        load(projectId).catch(() => undefined);
    },
    onError,
  });

  return {
    get: (projectId) => known.get(projectId),
    load,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async fetch(projectId, root) {
      loads.drop(projectId);
      take(await api.call('repositories.fetch', { projectId, root }));
    },
    async setBranchStart(projectId, root, start) {
      loads.drop(projectId);
      take(
        await api.call('repositories.setBranchStart', {
          projectId,
          root,
          start,
        }),
      );
    },
    async setSetup(projectId, root, change) {
      loads.drop(projectId);
      take(
        await api.call('repositories.setSetup', {
          projectId,
          root,
          ...change,
        }),
      );
    },
    runSetup: (projectId, root) =>
      api.call('repositories.runSetup', { projectId, root }),
  };
}
