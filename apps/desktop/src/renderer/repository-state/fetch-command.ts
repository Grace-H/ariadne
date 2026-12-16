import { isArchived } from '@ariadne/contracts';
import type { Command } from '../commands/registry.ts';
import { plural } from '../plural.ts';
import type { Shell } from '../shell.ts';

/**
 * **Fetch repositories** in Ctrl+K (#1080): fetches every repository the
 * chosen project's linked folders are in, as the project's identity, and
 * says how many it did and how far behind they are now.
 */
export function fetchRepositoriesCommand(
  shell: Pick<
    Shell,
    | 'api'
    | 'connected'
    | 'projects'
    | 'selectedProject'
    | 'showNotice'
    | 'showError'
  >,
): Command {
  const chosen = () =>
    shell.projects.find((project) => project.id === shell.selectedProject);
  return {
    id: 'repositories.fetch',
    title: 'Fetch repositories',
    keywords: ['git', 'pull', 'remote', 'branch', 'behind', 'update', 'sync'],
    enabled: () => {
      const project = chosen();
      return shell.connected && project !== undefined && !isArchived(project);
    },
    run: () => {
      const project = chosen();
      if (!project) return;
      void fetchAll(shell, project.id, project.name).catch(shell.showError);
    },
  };
}

const repositories = (count: number) =>
  count === 1 ? '1 repository' : `${count.toLocaleString('en')} repositories`;

async function fetchAll(
  shell: Pick<Shell, 'api' | 'showNotice'>,
  projectId: string,
  name: string,
): Promise<void> {
  const states = await shell.api.call('repositories.state', { projectId });
  const fetchable = states.repositories.filter(
    (repository) => repository.remote,
  );
  if (fetchable.length === 0) {
    shell.showNotice(`${name} has no repository with a remote to fetch.`);
    return;
  }
  shell.showNotice(`Fetching ${repositories(fetchable.length)}…`);
  let behind = 0;
  for (const repository of fetchable) {
    const { repositories: after } = await shell.api.call('repositories.fetch', {
      projectId,
      root: repository.root,
    });
    behind += after.find((each) => each.root === repository.root)?.behind ?? 0;
  }
  shell.showNotice(
    behind === 0
      ? `Fetched ${repositories(fetchable.length)}: all up to date.`
      : `Fetched ${repositories(fetchable.length)}: ${plural(behind, 'commit')} to catch up.`,
  );
}
