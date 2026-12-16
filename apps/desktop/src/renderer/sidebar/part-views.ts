/**
 * What each kind of sidebar part draws (#1218). Favourites and Pages are
 * written in the window's HTML and moved, not drawn here; the others are
 * small sections made from the project, one function each, so a new kind of
 * part is one function and a line in `drawPart`.
 */
import type { Page, Project, SavedView, SidebarPart } from '@ariadne/contracts';
import { el } from '../dom.ts';
import type { IconName } from '../icons.ts';
import { fillNavRow } from '../nav-row.ts';
import {
  drawAgents,
  type AgentActions,
  type AgentsState,
} from './agents-part.ts';
import { drawCode, type CodeActions, type CodeState } from './code-part.ts';
import {
  drawSearch,
  type SearchActions,
  type SearchState,
} from './search-part.ts';
import type { SearchResult } from './search-watch.ts';

/** What the window lets a part do when it is pressed. */
export interface PartActions extends CodeActions, AgentActions, SearchActions {
  openPage(id: string): void;
  openSavedView(id: string): void;
  openLink(url: string): void;
}

/** What parts read: the project and the things they point at. */
export interface PartContext {
  project: Project;
  page(id: string): Page | undefined;
  /** The project's saved task views, or undefined while they load. */
  savedViews(): readonly SavedView[] | undefined;
  /** What the host found in the project's folders, for the Code part. */
  code: CodeState;
  /** What the host counted in the project's runs, for the Agents part. */
  agents: AgentsState;
  /** What a smart section found, by part id. */
  search(part: SidebarPart): SearchResult | undefined;
  actions: PartActions;
}

/** A row of a part: an icon, the words and what pressing it opens. */
function row(
  name: IconName,
  label: string,
  open: () => void,
  { title, gone = false }: { title?: string; gone?: boolean } = {},
): HTMLButtonElement {
  const item = el('button', { type: 'button', className: 'nav-row part-row' });
  fillNavRow(item, name, label);
  if (title) item.title = title;
  if (gone) item.dataset['gone'] = 'true';
  item.addEventListener('click', open);
  return item;
}

/** A page or database pinned as a part. */
function pinnedPage(part: SidebarPart, { page, actions }: PartContext) {
  if (part.type !== 'page' && part.type !== 'database') return undefined;
  const found = page(part.pageId);
  const database = part.type === 'database';
  // A page the user deleted stays in the list, but says so (it has nothing to open).
  if (!found) {
    const missing = row(
      database ? 'database' : 'pages',
      'Page not found',
      () => {},
      { title: 'This page was deleted or moved to the trash.', gone: true },
    );
    missing.disabled = true;
    return missing;
  }
  const item = row(
    database ? 'database' : 'pages',
    found.title.trim() || 'Untitled',
    () => actions.openPage(found.id),
  );
  // A dot says an agent is working in the page.
  item.dataset['working'] = `page:${found.id}`;
  // The page's own emoji, when it has one, takes the place of the line icon.
  if (found.icon) {
    item
      .querySelector('.icon-glyph')
      ?.replaceWith(
        el('span', { className: 'part-emoji', textContent: found.icon }),
      );
  }
  return item;
}

function taskView(part: SidebarPart, context: PartContext) {
  if (part.type !== 'tasks') return undefined;
  const views = context.savedViews();
  // Still loading: leave the row out rather than flash a wrong one.
  if (views === undefined) return undefined;
  const view = views.find((v) => v.id === part.savedViewId);
  if (!view)
    return row('tasks', 'Task view not found', () => {}, {
      title: 'This saved view was deleted.',
      gone: true,
    });
  return row('tasks', view.name, () => context.actions.openSavedView(view.id));
}

function link(part: SidebarPart, { actions }: Pick<PartContext, 'actions'>) {
  if (part.type !== 'link') return undefined;
  return row('link', part.title, () => actions.openLink(part.url), {
    title: part.url,
  });
}

/** The element a part draws, or undefined for one with nothing to show yet. */
export function drawPart(
  part: SidebarPart,
  context: PartContext,
): HTMLElement | undefined {
  switch (part.type) {
    case 'agents':
      return drawAgents(context.project, context.agents, context.actions);
    case 'code':
      return drawCode(context.project, context.code, context.actions);
    case 'database':
    case 'page':
      return single(pinnedPage(part, context));
    case 'tasks':
      return single(taskView(part, context));
    case 'link':
      return single(link(part, context));
    case 'search': {
      const state: SearchState = { result: context.search(part) };
      return drawSearch(part, state, context.actions);
    }
    default:
      return undefined;
  }
}

/** A part that is one row: it sits in a group of its own, named by the part. */
function single(item: HTMLElement | undefined): HTMLElement | undefined {
  if (!item) return undefined;
  return el('div', { className: 'part-section part-single' }, item);
}
