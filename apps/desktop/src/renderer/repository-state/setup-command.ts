import { isArchived } from '@ariadne/contracts';
import type { Command } from '../commands/registry.ts';
import type { Shell } from '../shell.ts';

type SetupShell = Pick<
  Shell,
  | 'api'
  | 'connected'
  | 'projects'
  | 'selectedProject'
  | 'showNotice'
  | 'showError'
>;

/**
 * **Run repository setup** in Ctrl+K (#1081): runs the setup command of each
 * repository of the chosen project that has one, one after the other, and
 * says how many worked. The output is in Settings › Projects › Repositories.
 */
export function runSetupCommand(shell: SetupShell): Command {
  const chosen = () =>
    shell.projects.find((project) => project.id === shell.selectedProject);
  let running = false;
  return {
    id: 'repositories.runSetup',
    title: 'Run repository setup',
    keywords: [
      'install',
      'dependencies',
      'setup command',
      'pnpm',
      'npm',
      'env',
    ],
    enabled: () => {
      const project = chosen();
      return (
        shell.connected &&
        project !== undefined &&
        !isArchived(project) &&
        !running
      );
    },
    run: () => {
      const project = chosen();
      if (!project || running) return;
      running = true;
      setUpAll(shell, project.id, project.name)
        .catch(shell.showError)
        .finally(() => (running = false));
    },
  };
}

async function setUpAll(
  shell: Pick<Shell, 'api' | 'showNotice'>,
  projectId: string,
  name: string,
): Promise<void> {
  const { repositories } = await shell.api.call('repositories.state', {
    projectId,
  });
  const withCommand = repositories.filter(
    (repository) => repository.setup.command !== null,
  );
  if (withCommand.length === 0) {
    shell.showNotice(
      `${name} has no repository with a setup command: write one in Settings › Projects › Repositories.`,
    );
    return;
  }
  const failed: string[] = [];
  for (const repository of withCommand) {
    shell.showNotice(`Setting up ${repository.name}…`);
    const result = await shell.api.call('repositories.runSetup', {
      projectId,
      root: repository.root,
    });
    if (!result.ok) failed.push(repository.name);
  }
  shell.showNotice(
    failed.length === 0
      ? `Set up ${withCommand.length === 1 ? withCommand[0]!.name : `${withCommand.length} repositories`}.`
      : `Setting up failed for ${failed.join(', ')}. Run it from Settings › Projects › Repositories to see why.`,
  );
}
