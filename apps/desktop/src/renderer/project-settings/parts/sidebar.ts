import type { Project } from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { createPartControls } from './sidebar-parts.ts';
import type { ProjectSettingsGroup } from '../group.ts';

/**
 * How the project's sidebar draws its tool bar of views (#1217): the icons
 * alone, or with words under them as tiles that wrap, and putting the order
 * back to the usual one. The order itself is set where it shows, by
 * dragging the icons or with Alt and the arrow keys.
 */
export const sidebarGroup: ProjectSettingsGroup = {
  id: 'sidebar',
  title: 'Sidebar',
  settings: [
    {
      label: 'Words under the icons',
      help: 'Shows the sidebar’s views as tiles with their names, instead of icons alone.',
      keywords: ['tool bar', 'toolbar', 'tiles', 'labels', 'icons', 'views'],
      anchor: 'project-settings-sidebar',
    },
    {
      label: 'Parts of the sidebar',
      help: 'Shows or hides the sections below the icons: Agents, Code, Favourites, Pages and the pages, views and links pinned there.',
      keywords: ['parts', 'sections', 'agents', 'code', 'favourites', 'pages'],
      anchor: 'project-settings-sidebar-parts',
    },
    {
      label: 'Start the sidebar again from a kind',
      help: 'Sets the sidebar’s parts to what a new Software, Game, Board game, Writing, Research or Empty project starts with.',
      keywords: ['kind', 'software', 'game', 'writing', 'research', 'template'],
      anchor: 'project-settings-sidebar-kind',
    },
    {
      label: 'Reset the order of the views',
      help: 'Puts the sidebar’s views back in their usual order.',
      keywords: ['tool bar', 'reorder', 'default'],
      anchor: 'project-settings-sidebar-reset',
    },
  ],
  mount(context) {
    function tiles(project: Project): HTMLElement {
      const box = el('input', {
        type: 'checkbox',
        checked: project.sidebar?.tiles ?? false,
      });
      box.id = 'project-settings-sidebar-tiles';
      box.dataset['focusKey'] = 'sidebar:tiles';
      box.addEventListener('change', () => {
        context
          .save(project.id, { sidebar: { tiles: box.checked } })
          .catch((error: unknown) => {
            context.onError(error);
            context.redraw();
          });
      });
      return el(
        'label',
        { className: 'setting-check' },
        box,
        'Show words under the icons',
      );
    }

    function reset(project: Project): HTMLButtonElement {
      // Nothing to put back while the order is the usual one. It stays
      // enabled, so the keyboard stays on it after the press that emptied it.
      const nothing = (project.sidebar?.views.length ?? 0) === 0;
      const element = button('Reset the order', () => {
        if (nothing) return;
        const before = project.sidebar?.views ?? [];
        context
          .save(project.id, { sidebar: { views: [] } })
          .then(() =>
            context.showNotice(
              'The sidebar’s views are in their usual order.',
              {
                label: 'Undo',
                run: () => {
                  context
                    .save(project.id, { sidebar: { views: before } })
                    .catch(context.onError);
                },
              },
            ),
          )
          .catch(context.onError)
          .finally(() => context.focus('sidebar:reset'));
      });
      element.id = 'project-settings-sidebar-reset';
      element.dataset['focusKey'] = 'sidebar:reset';
      if (nothing) element.setAttribute('aria-disabled', 'true');
      return element;
    }

    const { parts, fromKind } = createPartControls(context);

    return {
      draw: (project) => [
        el('p', {
          className: 'settings-intro',
          textContent:
            'The row of icons under the project’s name opens its views. Drag an icon to move it, or press Alt and an arrow key on it; the first seven stay on the bar and the rest wait behind ⋯.',
        }),
        tiles(project),
        parts(project),
        fromKind(project),
        el('div', { className: 'settings-actions' }, reset(project)),
      ],
    };
  },
};
