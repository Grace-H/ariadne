/** Ctrl+K: Add a search to the sidebar (#1227), the same question as Add to sidebar › Search…. */
import {
  sidebarParts,
  type Project,
  type SidebarChange,
} from '@ariadne/contracts';
import { anyProject } from '../archived-projects.ts';
import { $, type Shell } from '../shell.ts';
import { askPartTarget } from './add-part-dialog.ts';

export function addSearchCommand(
  shell: Shell,
  change: (project: Project, request: SidebarChange) => void,
): void {
  const chosen = () => anyProject(shell, shell.selectedProject);
  shell.commands.add({
    id: 'sidebar.add-search',
    title: 'Add a search to the sidebar',
    keywords: ['smart section', 'saved search', 'pages', 'tasks', 'parts'],
    enabled: () => shell.connected && chosen() !== undefined,
    run: () => {
      const project = chosen();
      if (!project) return;
      shell.run(
        askPartTarget({
          type: 'search',
          pages: [],
          views: [],
          parts: sidebarParts(project),
          opener: $('#project-menu-button'),
        }).then((target) => {
          if (target && chosen()?.id === project.id)
            change(project, { action: 'add', type: 'search', ...target });
        }),
      );
    },
  });
}
