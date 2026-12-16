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

/** What the window lets a part do when it is pressed. */
export interface PartActions {
  openRuns(): void;
  openPage(id: string): void;
  openSavedView(id: string): void;
  openLink(url: string): void;
  /** Opens Settings › Projects on the project's linked folders. */
  openFolders(project: Project): void;
}

/** What parts read: the project and the things they point at. */
export interface PartContext {
  project: Project;
  page(id: string): Page | undefined;
  /** The project's saved task views, or undefined while they load. */
  savedViews(): readonly SavedView[] | undefined;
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

function section(heading: string, ...rows: HTMLElement[]): HTMLElement {
  const title = el('h2', {
    className: 'sidebar-heading',
    textContent: heading,
  });
  const list = el('div', { className: 'part-rows' }, ...rows);
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', heading);
  return el('div', { className: 'part-section' }, title, list);
}

/** The folder's last name, for a row. */
function folderName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  return (
    trimmed.slice(
      Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1,
    ) || path
  );
}

function agents({ actions }: PartContext): HTMLElement {
  return section('Agents', row('agents', 'Agent runs', actions.openRuns));
}

function code({ project, actions }: PartContext): HTMLElement {
  const open = () => actions.openFolders(project);
  const rows =
    project.folders.length === 0
      ? [row('folderPlus', 'Link a folder', open)]
      : project.folders.map((folder) =>
          row(
            folder.missing ? 'folder' : 'repository',
            folderName(folder.path),
            open,
            {
              title: folder.missing
                ? `${folder.path} (not found)`
                : folder.path,
              gone: folder.missing,
            },
          ),
        );
  return section('Code', ...rows);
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
      return agents(context);
    case 'code':
      return code(context);
    case 'database':
    case 'page':
      return single(pinnedPage(part, context));
    case 'tasks':
      return single(taskView(part, context));
    case 'link':
      return single(link(part, context));
    default:
      return undefined;
  }
}

/** A part that is one row: it sits in a group of its own, named by the part. */
function single(item: HTMLElement | undefined): HTMLElement | undefined {
  if (!item) return undefined;
  return el('div', { className: 'part-section part-single' }, item);
}
