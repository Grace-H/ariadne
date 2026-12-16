import { RepositoryState } from '@ariadne/contracts';
import { identityGit } from '../identities/identity-git-env.ts';
import type { HostContext, HostFeature } from '../host-feature.ts';
import { GitError, run } from '../git.ts';
import { RpcError } from '../rpc.ts';
import {
  recordSetupResult,
  setupOf,
  setSetup,
} from '../repository-setup/store.ts';
import { SetupRuns } from '../repository-setup/setup-runs.ts';
import { setBranchStart } from './branch-start.ts';
import { projectBrings } from './brings.ts';
import { projectRepositoryStates } from './state.ts';

/** Longest a fetch may take before it is given up on. */
const FETCH_TIMEOUT_MS = 120_000;

/**
 * A project's repositories as they are on disk (#1080): branch, default
 * branch, behind and ahead, uncommitted changes, **Fetch** as the project's
 * identity, and where new branches start. Every window hears a change made
 * through here and reads the state again.
 */
export function repositoryStateFeature({
  workspace: { projects, identities },
  clients,
  db,
  dataFolder,
  tracker,
}: Pick<
  HostContext,
  'workspace' | 'clients' | 'db' | 'dataFolder' | 'tracker'
>): HostFeature<
  | 'repositories.state'
  | 'repositories.fetch'
  | 'repositories.setBranchStart'
  | 'repositories.setSetup'
  | 'repositories.runSetup'
  | 'repositories.brings'
> {
  const setupRuns = new SetupRuns(() => tracker.begin());
  const read = (projectId: string) =>
    projectRepositoryStates(projects.get(projectId), db);
  const told = (projectId: string) =>
    clients.broadcast({
      type: 'event',
      event: 'repositories.state',
      data: { projectId },
    });
  /** The repository the project links at `root`, or why not. */
  async function known(
    projectId: string,
    root: string,
  ): Promise<RepositoryState> {
    const found = (await read(projectId)).repositories.find(
      (each) => each.root === root,
    );
    if (!found)
      throw new RpcError(
        'bad_request',
        'That repository is not linked to the project, or is not on this computer',
      );
    return found;
  }
  return {
    handlers: {
      'repositories.state': ({ projectId }) => read(projectId),
      'repositories.brings': ({ projectId }) =>
        projectBrings(projects.get(projectId)),
      'repositories.fetch': async ({ projectId, root }) => {
        const repository = await known(projectId, root);
        if (!repository.remote)
          throw new RpcError(
            'bad_request',
            'This repository has no remote to fetch from',
          );
        const { env } = identityGit(
          { identities, dataFolder },
          projects.get(projectId).identityId,
        );
        const end = tracker.begin();
        try {
          await run('git', ['fetch', '--prune', '--quiet'], root, {
            overlay: env,
            timeout: FETCH_TIMEOUT_MS,
          });
        } catch (error) {
          throw new RpcError(
            'bad_request',
            `Couldn’t fetch ${repository.name}: ${
              error instanceof GitError ? error.message : String(error)
            }`,
          );
        } finally {
          end();
        }
        told(projectId);
        return read(projectId);
      },
      'repositories.setBranchStart': async ({ projectId, root, start }) => {
        await known(projectId, root);
        setBranchStart(db, projectId, root, start);
        told(projectId);
        return read(projectId);
      },
      'repositories.setSetup': async ({ projectId, root, command, copy }) => {
        await known(projectId, root);
        const current = setupOf(db, projectId, root);
        setSetup(db, projectId, root, {
          command: command === undefined ? current.command : command,
          copy: copy === undefined ? current.copy : [...new Set(copy)],
        });
        told(projectId);
        return read(projectId);
      },
      'repositories.runSetup': async ({ projectId, root }) => {
        const repository = await known(projectId, root);
        const { command } = setupOf(db, projectId, root);
        if (command === null)
          throw new RpcError(
            'bad_request',
            'This repository has no setup command: write one first',
          );
        const result = await setupRuns.run(
          `${projectId}\0${root}`,
          command,
          repository.folders[0] ?? root,
        );
        recordSetupResult(db, projectId, root, result);
        told(projectId);
        return result;
      },
    },
    close: () => setupRuns.close(),
  };
}
