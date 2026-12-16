import { isArchived, type Project } from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import type { ProjectSettingsGroup } from '../group.ts';

/**
 * Archive (or Restore) and Delete project. Archiving offers Undo; Duplicate project copies how it works, and a
 * delete asks about the shared folder and leaves the project's pages and tasks
 * in no project.
 */
export const archiveGroup: ProjectSettingsGroup = {
  id: 'archive',
  title: 'Archive or delete',
  settings: [
    {
      label: 'Archive project',
      help: 'Takes a finished project out of the rail, lists, Home and search.',
      keywords: ['finish', 'hide', 'restore', 'unarchive'],
      anchor: 'project-settings-archive-button',
    },
    {
      label: 'Duplicate project',
      help: 'Makes a new project with this one’s instructions, settings and agents, and no memory or files.',
      keywords: ['copy', 'clone', 'template', 'new project from'],
      anchor: 'project-settings-duplicate',
    },
    {
      label: 'Delete project',
      help: 'Deletes the project and asks what to do with its shared folder; its pages and tasks stay, in no project.',
      keywords: ['remove'],
      anchor: 'project-settings-delete',
    },
  ],
  mount(context) {
    function toggle(project: Project): HTMLButtonElement {
      const archived = isArchived(project);
      const element = button(
        archived ? 'Restore project' : 'Archive project',
        () => {
          element.disabled = true;
          context
            .setArchived(project, !archived)
            .catch(context.onError)
            .finally(() => {
              element.disabled = false;
              // The button became its opposite: keep the keyboard on it.
              context.focus('archive');
            });
        },
      );
      element.id = 'project-settings-archive-button';
      element.dataset['focusKey'] = 'archive';
      return element;
    }

    function duplicate(project: Project): HTMLButtonElement {
      const element = button('Duplicate project', () => {
        element.setAttribute('aria-disabled', 'true');
        context
          .duplicate(project)
          .catch(context.onError)
          .finally(() => element.removeAttribute('aria-disabled'));
      });
      element.id = 'project-settings-duplicate';
      element.dataset['focusKey'] = 'duplicate';
      element.title =
        'A new project with the same instructions, settings and agents, and no memory or files';
      return element;
    }

    function remove(project: Project): HTMLButtonElement {
      const element = button('Delete project', () =>
        context.confirmDelete(project, element),
      );
      element.id = 'project-settings-delete';
      element.className = 'project-delete';
      element.dataset['focusKey'] = 'delete';
      return element;
    }

    return {
      draw: (project) => [
        el('p', {
          className: 'settings-intro',
          textContent: isArchived(project)
            ? 'Archived: out of the rail, the project lists, Home and search. Restore puts it back where it was.'
            : 'Archiving takes a finished project out of the rail, the project lists, Home and search; its pages, tasks and settings stay. Duplicating makes a new project with its instructions, settings and agents. Deleting asks what to do with its shared folder and leaves its pages and tasks in no project.',
        }),
        el(
          'div',
          { className: 'settings-actions' },
          toggle(project),
          duplicate(project),
          remove(project),
        ),
      ],
    };
  },
};
