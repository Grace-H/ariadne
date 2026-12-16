import { el } from '../../dom.ts';
import { iconButton, type IconName } from '../../icons.ts';
import { pageGlyph } from '../../page-icons/page-glyph.ts';
import { rowCount } from '../../databases/rows.ts';
import type { Shell } from '../../shell.ts';
import { runActivityOf } from '../../run-activity/feed.ts';
import { syncWorkingOn } from '../../run-activity/sync.ts';
import { activityTime } from '../../task-activity/activity-text.ts';
import type { TreeRow } from '../tree.ts';

/** What a row does when clicked, and what its buttons do. */
export interface RowHandlers {
  open(id: string): void;
  add(id: string): void;
  /** Folds or unfolds the page's subpages. */
  fold(id: string): void;
  /** Opens the page's menu under its ⋯ button. */
  menu(id: string, button: HTMLElement): void;
  /** Wires the row's drag and drop. */
  drag(row: HTMLElement, id: string): void;
  /** A key pressed on the row's tree item. */
  key(event: KeyboardEvent, id: string): void;
  /** The tree item took focus. */
  focus(id: string): void;
}

/** A page's row; drawn flat, so its level and place are told in ARIA. */
export function renderTreeRow(
  shell: Shell,
  node: TreeRow,
  roving: string | undefined,
  on: RowHandlers,
): HTMLLIElement {
  const id = node.page.id;
  const selected = id === shell.current?.id;
  const item = el('li');
  item.dataset.id = id;
  item.setAttribute('role', 'treeitem');
  item.tabIndex = id === roving ? 0 : -1;
  item.setAttribute('aria-selected', String(selected));
  item.setAttribute('aria-level', String(node.level));
  item.setAttribute('aria-posinset', String(node.position));
  item.setAttribute('aria-setsize', String(node.siblings));
  item.style.setProperty('--level', String(node.level));
  if (node.hasChildren)
    item.setAttribute('aria-expanded', String(node.expanded));

  const row = el('div', { className: 'row', draggable: true });
  row.classList.toggle('selected', selected);
  const label = titleLabel(node.page);
  label.dataset['dotAfter'] = '';
  const daily = shell.dailyNotes.some((note) => note.pageId === id);
  const menu = rowButton('more', 'Page actions', () => on.menu(id, menu));
  menu.setAttribute('aria-haspopup', 'menu');
  row.append(
    foldControl(node, () => on.fold(id)),
    pageGlyph(node.page, daily),
    label,
    ...badges(shell, node),
    rowButton('plus', 'Add a page inside', () => on.add(id)),
    menu,
  );
  row.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('button')) return;
    on.open(id);
  });
  // An amber dot when an agent works in the page, or in a subpage it hides.
  row.dataset['working'] =
    node.hasChildren && !node.expanded ? `branch:${id}` : `page:${id}`;
  syncWorkingOn(row, {
    activity: runActivityOf(shell.api).list(),
    pagesById: shell.pagesById,
  });
  item.addEventListener('focus', () => on.focus(id));
  item.addEventListener('keydown', (event) => {
    if (event.target !== item) return;
    on.key(event, id);
  });
  on.drag(row, id);
  item.append(row);
  return item;
}

/**
 * A page's title. One without a title shows dimmed with when it was made
 * (Untitled · 3 min ago), so several of them can be told apart.
 */
function titleLabel(page: TreeRow['page']): HTMLElement {
  if (page.title)
    return el('span', { className: 'label', textContent: page.title });
  const label = el('span', { className: 'label untitled' });
  label.append(
    'Untitled',
    el('span', {
      className: 'untitled-when',
      textContent: ` · ${activityTime(page.createdAt)}`,
    }),
  );
  return label;
}

/**
 * The chevron before a page with subpages, which folds them. Pages without
 * any keep its place empty, so every title lines up. The keyboard folds from
 * the tree item itself (Left and Right), so the button is no tab stop.
 */
function foldControl(node: TreeRow, toggle: () => void): HTMLElement {
  if (!node.hasChildren)
    return el('span', { className: 'row-fold row-fold-space' });
  const button = iconButton(
    node.expanded ? 'chevronDown' : 'chevronRight',
    node.expanded ? 'Fold subpages' : 'Unfold subpages',
  );
  button.classList.add('row-fold');
  button.tabIndex = -1;
  button.addEventListener('click', toggle);
  return button;
}

/** A database's row count, Template, and the project of a top-level page. */
function badges(shell: Shell, node: TreeRow): HTMLElement[] {
  const found: HTMLElement[] = [];
  if (node.page.isDatabase) {
    const badge = el('span', {
      className: 'badge',
      textContent: node.rows.toLocaleString(),
      title: rowCount(node.rows),
    });
    badge.append(
      el('span', {
        className: 'visually-hidden',
        textContent: node.rows === 1 ? ' row' : ' rows',
      }),
    );
    found.push(badge);
  }
  if (node.page.isTemplate) {
    found.push(el('span', { className: 'badge', textContent: 'Template' }));
  }
  // With every project shown, a top-level page says which one it is in.
  const project =
    shell.selectedProject === undefined && node.page.parentId === null
      ? shell.projects.find((p) => p.id === node.page.projectId)
      : undefined;
  if (project) {
    found.push(
      el('span', {
        className: 'badge project-badge',
        textContent: project.icon || project.name,
        title: project.name,
      }),
    );
  }
  return found;
}

function rowButton(name: IconName, label: string, onClick: () => void) {
  const element = iconButton(name, label);
  element.addEventListener('click', onClick);
  // Reached with the keyboard through the tree item's own keys instead.
  element.tabIndex = -1;
  return element;
}
