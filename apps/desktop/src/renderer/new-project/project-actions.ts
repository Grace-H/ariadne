import type { Project } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { openDeleteProject } from '../delete-project/delete-dialog.ts';
import { projectLifecycleCommands } from '../project-commands.ts';
import type { Shell } from '../shell.ts';
import type { CloneUi } from '../repository-clone/clone-ui.ts';
import { openNewProject } from './new-project-dialog.ts';

export interface ProjectActionsOptions {
  api: Pick<AriadneBridge, 'call' | 'pickFolders' | 'trashSharedFiles'>;
  /** The window: its projects, notices, errors and Ctrl+K commands. */
  shell: Pick<
    Shell,
    | 'commands'
    | 'connected'
    | 'projects'
    | 'selectedProject'
    | 'showNotice'
    | 'showError'
  >;
  clones: Pick<CloneUi, 'open'>;
  /** Shows a project the host answered with, in every view of the window. */
  take(project: Project): void;
  /** Chooses the project and shows its home. */
  openHome(id: string): void;
  /** Project `id` was deleted: its pages and tasks are now in no project. */
  deleted(id: string): void;
}

export interface ProjectActions {
  /** **New project…**: the walk-through. */
  newProject(opener: HTMLElement | null): void;
  /** **Duplicate project**: a copy with the same way of working. */
  duplicate(project: Project): Promise<void>;
  /** **Delete project**: asks about the shared folder, then deletes. */
  confirmDelete(project: Project, opener: HTMLElement, after: () => void): void;
}

/**
 * The project's whole life in the window (#1084): made by the walk-through
 * (landing on its home, with the clone dialog next when it starts from a
 * repository), copied, and deleted with a question about its shared folder.
 */
export function createProjectActions(
  options: ProjectActionsOptions,
): ProjectActions {
  const { api, shell } = options;
  /** A copy is being made: a second press waits for it. */
  let duplicating = false;
  const actions: ProjectActions = {
    newProject(opener) {
      openNewProject({
        api,
        projects: () => shell.projects,
        opener,
        onError: shell.showError,
        onCreated(project, { clone }) {
          options.take(project);
          shell.showNotice(`Created ${project.name}.`);
          options.openHome(project.id);
          // The repository is the next thing to choose.
          if (clone) options.clones.open(project, null);
        },
      });
    },
    async duplicate(project) {
      if (duplicating) return;
      duplicating = true;
      try {
        const copy = await api.call('projects.duplicate', { id: project.id });
        options.take(copy);
        options.openHome(copy.id);
        shell.showNotice(
          `Duplicated ${project.name} as ${copy.name}. Its instructions, settings and agents came along; its memory and files did not.`,
        );
      } finally {
        duplicating = false;
      }
    },
    confirmDelete(project, opener, after) {
      openDeleteProject({
        api,
        project,
        opener,
        onError: shell.showError,
        onDeleted() {
          options.deleted(project.id);
          shell.showNotice(
            `Deleted ${project.name}. Its pages and tasks are now in no project.`,
          );
          after();
        },
      });
    },
  };
  shell.commands.add(
    ...projectLifecycleCommands(
      shell,
      actions,
      () => shell.projects.find((p) => p.id === shell.selectedProject),
      shell.showError,
    ),
  );
  return actions;
}
