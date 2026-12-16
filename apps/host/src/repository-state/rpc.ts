import { RepositoryState } from '@ariadne/contracts';
import { identityGit } from '../identities/identity-git-env.ts';
import type { HostContext, HostFeature } from '../host-feature.ts';
import { GitError, run } from '../git.ts';
import { RpcError } from '../rpc.ts';
import { setBranchStart } from './branch-start.ts';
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
  'repositories.state' | 'repositories.fetch' | 'repositories.setBranchStart'
> {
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
    },
  };
}
