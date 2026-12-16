import type { HostContext, HostFeature } from '../host-feature.ts';
import { identityGit } from '../identities/identity-git-env.ts';
import { listGitHubRepositories } from './github-list.ts';
import { CloneLedger } from './ledger.ts';
import { RepositoryCloner, type CloneDeps } from './cloner.ts';
import { setUpClone } from '../repository-setup/after-clone.ts';
import { SetupRuns } from '../repository-setup/setup-runs.ts';

/**
 * Cloning a repository into a project (#1199), from Settings › Projects
 * and Ctrl+K. Every window hears the list of clones as it changes, so the
 * dialog and the Folders group in each follow the same progress. An update
 * waits for a clone under way, as it waits for agent runs.
 */
export function repositoryCloneFeature(
  {
    workspace: { projects, identities },
    clients,
    tracker,
    dataFolder,
    db,
  }: HostContext,
  options: Pick<
    CloneDeps,
    'codeFolder' | 'extraProtocols' | 'progressEveryMs'
  > = {},
): HostFeature<
  | 'repositories.cloneTarget'
  | 'repositories.githubList'
  | 'repositories.clone'
  | 'repositories.cancelClone'
  | 'repositories.dismissClone'
  | 'repositories.clones'
> {
  const gitAsFor = (identityId: string | null) =>
    identityGit({ identities, dataFolder }, identityId).as;
  const gitEnvOf = (identityId: string) =>
    identityGit({ identities, dataFolder }, identityId).env;
  const setupRuns = new SetupRuns(() => tracker.begin());
  const cloner = new RepositoryCloner({
    ...options,
    projects,
    identities,
    gitEnvOf,
    ledger: new CloneLedger(db),
    changed: (data) =>
      clients.broadcast({ type: 'event', event: 'repositories.clones', data }),
    begin: () => tracker.begin(),
    setUp: (clone, signal) =>
      setUpClone(
        {
          db,
          runs: setupRuns,
          changed: (projectId) =>
            clients.broadcast({
              type: 'event',
              event: 'repositories.state',
              data: { projectId },
            }),
        },
        clone,
        signal,
      ),
  });
  // Clones a stop cut short are cleaned up, and say so.
  cloner.recover().catch(() => {});
  return {
    handlers: {
      'repositories.cloneTarget': ({ projectId, name, parent }) =>
        cloner.target(projectId, name, parent),
      'repositories.githubList': ({ projectId }) => {
        const as = gitAsFor(projects.get(projectId).identityId);
        return listGitHubRepositories({
          overlay: gitEnvOf(as.identityId),
          github: as.github,
          identityId: as.identityId,
          identityName: as.identityName,
        });
      },
      'repositories.clone': ({ projectId, address, folder, replaces, setup }) =>
        cloner.start(projectId, address, folder, { replaces, setup }),
      'repositories.cancelClone': ({ id }) => cloner.cancel(id),
      'repositories.dismissClone': ({ id }) => {
        cloner.dismiss(id);
        return { ok: true as const };
      },
      'repositories.clones': () => cloner.list(),
    },
    close: async () => {
      await cloner.close();
      await setupRuns.close();
    },
  };
}
