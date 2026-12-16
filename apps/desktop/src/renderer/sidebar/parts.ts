/**
 * The sidebar's parts (#1218): the sections between the tool bar and the
 * foot, from the chosen project's list. Favourites and Pages are the
 * window's own sections; they are moved and hidden here, never rebuilt, so
 * the tree keeps its scroll, folds and focus. The other parts are drawn by
 * `part-views.ts`, again only when what they show changed.
 */
import {
  DEFAULT_SIDEBAR_PARTS,
  sidebarParts,
  type Project,
  type SavedView,
  type SidebarPart,
} from '@ariadne/contracts';
import { anyProject } from '../archived-projects.ts';
import { latestAnswer } from '../latest-answer.ts';
import { holdWhilePressed } from '../press-guard.ts';
import type { AriadneBridge } from '../../ipc.ts';
import type { Shell } from '../shell.ts';
import { partKey } from './part-key.ts';
import { drawPart, type PartActions } from './part-views.ts';
import { runActivityOf } from '../run-activity/feed.ts';
import { syncWorking } from '../run-activity/sync.ts';
import { createAgentsWatch } from './agents-watch.ts';
import { createWorkspaceWatch } from './workspace-watch.ts';

export interface SidebarPartsOptions {
  shell: Pick<
    Shell,
    'projects' | 'archivedProjects' | 'selectedProject' | 'pagesById' | 'run'
  >;
  api: Pick<
    AriadneBridge,
    'call' | 'onHostEvent' | 'onHostState' | 'getHostState'
  >;
  /** The element that holds the sections. */
  root: HTMLElement;
  actions: PartActions;
}

export interface SidebarParts {
  /** Shows the parts of the project chosen now. */
  render(): void;
}

/** The parts to show: the chosen project's, or the usual two for all projects. */
export function shownParts(project: Project | undefined): SidebarPart[] {
  return [...(project ? sidebarParts(project) : DEFAULT_SIDEBAR_PARTS)].filter(
    (part) => !part.hidden,
  );
}

/** Puts the keyboard on the control of `element` with `key`, or its first button. */
function refocus(element: HTMLElement, key: string | undefined): void {
  const same = key
    ? element.querySelector<HTMLElement>(
        `[data-focus-key="${CSS.escape(key)}"]`,
      )
    : null;
  (same ?? element.querySelector('button'))?.focus();
}

/** Puts `wanted` in order, moving sections only when the order changed. */
function place(
  root: HTMLElement,
  wanted: readonly HTMLElement[],
  own: ReadonlyMap<string, HTMLElement>,
): void {
  const current = [...root.children].filter((child) =>
    wanted.includes(child as HTMLElement),
  );
  const same =
    current.length === wanted.length &&
    current.every((child, index) => child === wanted[index]);
  if (same) return;
  const hiddenOwn = [...own.values()].filter((element) => element.hidden);
  root.append(...wanted, ...hiddenOwn);
}

export function createSidebarParts({
  shell,
  api,
  root,
  actions,
}: SidebarPartsOptions): SidebarParts {
  /** The window's own sections, by part type. */
  const own = new Map<string, HTMLElement>();
  for (const type of ['favourites', 'pages'])
    for (const found of root.querySelectorAll<HTMLElement>(
      `[data-part="${type}"]`,
    ))
      own.set(type, found);

  /** Drawn sections by part id, with what they were drawn from. */
  const drawn = new Map<string, { key: string; element: HTMLElement }>();
  let savedViews: readonly SavedView[] | undefined;
  const loads = latestAnswer();
  const workspace = createWorkspaceWatch(api, () => render());
  const agents = createAgentsWatch(api, () => render());
  /** Whether the saved views were asked for already. */
  let requested = false;

  function loadViews(): void {
    const load = loads.ask();
    shell.run(
      api.call('savedViews.list').then((views) => {
        if (load.stale()) return;
        savedViews = views;
        render();
      }),
    );
  }
  api.onHostEvent((event) => {
    if (event.event === 'savedViews.changed' && savedViews !== undefined)
      loadViews();
  });

  /** What a part's drawing depends on, so it is redrawn only when this changes. */
  function keyOf(part: SidebarPart, project: Project): string {
    if (part.type === 'tasks' && savedViews === undefined && !requested) {
      requested = true;
      loadViews();
    }
    return partKey(part, {
      project,
      page: (id) => shell.pagesById.get(id),
      savedViews,
      code: workspace.state(project),
      agents: agents.state(project),
    });
  }

  /** Draws `part` again if what it shows changed; its element, or nothing. */
  function drawnPart(
    part: SidebarPart,
    project: Project,
  ): HTMLElement | undefined {
    const key = keyOf(part, project);
    const before = drawn.get(part.id);
    if (before?.key === key) return before.element;
    const element = drawPart(part, {
      project,
      page: (id) => shell.pagesById.get(id),
      savedViews: () => savedViews,
      code: workspace.state(project),
      agents: agents.state(project),
      actions,
    });
    if (!element) {
      drawn.delete(part.id);
      return undefined;
    }
    element.dataset['part'] = part.type;
    element.dataset['partId'] = part.id;
    // A part redrawn while its row has focus keeps the focus on the new row.
    const active = document.activeElement;
    const focused = before?.element.contains(active) === true;
    const focusKey = focused
      ? (active as HTMLElement).dataset['focusKey']
      : undefined;
    drawn.set(part.id, { key, element });
    before?.element.replaceWith(element);
    if (focused) refocus(element, focusKey);
    return element;
  }

  /** Puts the amber dots where agents work, in place (#1223). */
  const activity = runActivityOf(api);
  function showWorking(project: Project | undefined): void {
    const heading = root.querySelector<HTMLElement>('#pages-head');
    if (heading) heading.dataset['working'] = `pages:${project?.id ?? '*'}`;
    syncWorking(root, {
      activity: activity.list(),
      pagesById: shell.pagesById,
    });
  }
  activity.onChange(() =>
    showWorking(anyProject(shell, shell.selectedProject)),
  );

  // A count that arrives under the pointer waits for the click to land.
  const press = holdWhilePressed(root, () => render());

  function render(): void {
    if (press.held()) return;
    const project = anyProject(shell, shell.selectedProject);
    const parts = shownParts(project);
    const wanted: HTMLElement[] = [];
    const keep = new Set<string>();
    for (const part of parts) {
      const builtIn = own.get(part.type);
      if (builtIn) builtIn.hidden = false;
      const element =
        builtIn ?? (project ? drawnPart(part, project) : undefined);
      if (!element) continue;
      if (!builtIn) keep.add(part.id);
      wanted.push(element);
    }
    // Sections a project doesn't show stay in the window, hidden.
    for (const [type, element] of own)
      if (!parts.some((part) => part.type === type)) element.hidden = true;
    for (const [id, entry] of [...drawn])
      if (!keep.has(id)) {
        entry.element.remove();
        drawn.delete(id);
      }
    place(root, wanted, own);
    showWorking(project);
    // Counting runs and reading branches go on only while their part shows.
    const shows = (type: string) => parts.some((part) => part.type === type);
    agents.watch(shows('agents') ? project : undefined);
    workspace.watch(shows('code') ? project : undefined);
  }

  return { render };
}
