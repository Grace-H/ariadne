import type { HostContext, HostFeature } from '../host-feature.ts';
import { identityGit } from '../identities/identity-git-env.ts';
import { listGitHubRepositories } from './github-list.ts';
import { RepositoryCloner, type CloneDeps } from './cloner.ts';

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
  const cloner = new RepositoryCloner({
    ...options,
    projects,
    identities,
    gitEnvOf,
    changed: (data) =>
      clients.broadcast({ type: 'event', event: 'repositories.clones', data }),
    begin: () => tracker.begin(),
  });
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
      'repositories.clone': ({ projectId, address, folder, replaces }) =>
        cloner.start(projectId, address, folder, replaces),
      'repositories.cancelClone': ({ id }) => cloner.cancel(id),
      'repositories.dismissClone': ({ id }) => {
        cloner.dismiss(id);
        return { ok: true as const };
      },
      'repositories.clones': () => cloner.list(),
    },
    close: () => cloner.close(),
  };
}
