import {
  changeParts,
  sidebarParts,
  type Page,
  type Project,
  type SavedView,
  type SidebarChange,
  type SidebarPart,
} from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { latestAnswer } from '../../latest-answer.ts';
import { addControl, kindControl } from './sidebar-part-add.ts';
import { partRow } from './sidebar-part-row.ts';
import { factsFor } from '../../sidebar/part-edit.ts';
import type { ProjectSettingsContext } from '../group.ts';

/**
 * The sidebar group's controls for its parts (#1218, #1220): show or hide,
 * move, take out and add each one, and start the list again from a kind.
 * They make the same changes as the sidebar's own edit mode.
 */
export function createPartControls(context: ProjectSettingsContext): {
  parts(project: Project): HTMLElement;
  add(project: Project): HTMLElement;
  fromKind(project: Project): HTMLElement;
  /** Loads the pages and views the parts point at, and follows them. */
  show(): void;
  hide(): void;
} {
  let pages: readonly Page[] = [];
  let views: readonly SavedView[] = [];
  let stop: (() => void) | undefined;

  const pageLoads = latestAnswer();
  const viewLoads = latestAnswer();

  function load(): void {
    const asked = pageLoads.ask();
    context.api.call('pages.list').then((answer) => {
      if (asked.stale()) return;
      pages = answer;
      context.redraw();
    }, context.onError);
    const askedViews = viewLoads.ask();
    context.api.call('savedViews.list').then((answer) => {
      if (askedViews.stale()) return;
      views = answer;
      context.redraw();
    }, context.onError);
  }

  /** Saves a new list of parts; Undo puts `before` back. */
  function saveParts(
    project: Project,
    parts: readonly SidebarPart[],
    focusKey: string,
    notice?: string,
  ): void {
    const before = [...sidebarParts(project)];
    context
      .save(project.id, { sidebar: { parts: [...parts] } })
      .then(() => {
        if (notice)
          context.showNotice(notice, {
            label: 'Undo',
            run: () => {
              context
                .save(project.id, { sidebar: { parts: before } })
                .catch(context.onError);
            },
          });
      })
      .catch((error: unknown) => {
        context.onError(error);
        context.redraw();
      })
      .finally(() => context.focus(focusKey));
  }

  /** Makes `request` to the project's parts, as the sidebar's edit mode does. */
  function change(
    project: Project,
    request: SidebarChange,
    focusKey: string,
  ): void {
    const result = changeParts(
      sidebarParts(project),
      request,
      factsFor(project, pages, views),
    );
    if ('error' in result) context.showNotice(result.error);
    else saveParts(project, result.parts, focusKey, result.summary);
  }

  function parts(project: Project): HTMLElement {
    const all = sidebarParts(project);
    const list = el(
      'div',
      { className: 'sidebar-part-list' },
      ...all.map((part, index) =>
        partRow(
          { change, pages: () => pages, views: () => views },
          project,
          part,
          [index, all.length],
        ),
      ),
    );
    list.id = 'project-settings-sidebar-parts';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Parts of the sidebar');
    return list;
  }

  return {
    parts,
    add: (project: Project) =>
      addControl(context, project, {
        pages: () => pages,
        loadViews: async () =>
          (views = await context.api.call('savedViews.list')),
        change,
      }),
    fromKind: (project: Project) =>
      kindControl((parts, notice) =>
        saveParts(project, parts, 'sidebar:kind', notice),
      ),
    show() {
      load();
      stop ??= context.api.onHostEvent((event) => {
        if (
          event.event === 'pages.changed' ||
          event.event === 'savedViews.changed'
        )
          load();
      });
    },
    hide() {
      pageLoads.drop();
      viewLoads.drop();
      stop?.();
      stop = undefined;
    },
  };
}
