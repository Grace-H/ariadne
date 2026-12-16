import { didAction } from '../../tips/actions.ts';
import { el } from '../../dom.ts';
import { createVirtualList } from '../../virtual-list/virtual-list.ts';
import { foldKey, keyboardMove, type TreeRow } from '../tree.ts';
import type { TreeContext } from './context.ts';
import { shownPages } from './listing.ts';
import type { TreePageActions } from './page-actions.ts';
import { wireDrag } from './drag.ts';
import { renderTreeRow } from './tree-row.ts';

const MOVE_KEYS = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowRight: 'in',
  ArrowLeft: 'out',
} as const;

/**
 * Alt+Shift and an arrow, as the editor moves blocks. Alt+Left and Right
 * alone stay Back and Forward.
 */
function movesPage(event: KeyboardEvent): boolean {
  return (
    event.altKey &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    event.key in MOVE_KEYS
  );
}

/** The tree's drawn rows. */
export interface TreeList {
  /** Shows `ctx.rows`. */
  setRows(): void;
  /** Opens the page, as a click on its row does. */
  open(id: string): Promise<void>;
  /** The drawn row of `id`, if it is drawn. */
  row(id: string): HTMLElement | undefined;
  /** Scrolls to the row of `id`, draws it and returns it. */
  reveal(id: string): HTMLElement | undefined;
}

/**
 * The tree's rows: drawn as they scroll into view, with one tab stop that
 * the arrows move, keys that open, add, move and delete pages, and drag
 * and drop.
 */
export function createTreeList(
  ctx: TreeContext,
  actions: TreePageActions,
  {
    fold,
    openMenu,
  }: {
    /** Folds or unfolds a page's subpages and draws the tree again. */
    fold(id: string, folded: boolean): void;
    /** Opens a page's menu from its ⋯ button, or from the row for a key. */
    openMenu(id: string, from: HTMLElement): void;
  },
): TreeList {
  const { shell } = ctx;
  const open = (id: string) => {
    shell.showPages(id);
    didAction('page-opened-from-tree');
    return shell.openPage(id);
  };
  // Long trees draw only the rows in view. The tab stop and a dragged row
  // stay drawn, so Tab and a drop still find them.
  const list = createVirtualList<TreeRow>({
    container: ctx.tree,
    key: (row) => row.page.id,
    render: (node) =>
      renderTreeRow(shell, node, ctx.roving, {
        open(id) {
          shell.focusedId = id;
          shell.run(open(id));
        },
        add: (id) => shell.run(actions.createPage(id)),
        fold: (id) => fold(id, !ctx.folds.has(id)),
        menu: (id, button) => openMenu(id, button),
        drag: (row, id) => wireDrag(ctx, row, id, actions),
        key: (event, id) => shell.run(onItemKey(event, id)),
        focus(id) {
          shell.focusedId = id;
          setRoving(id);
        },
      }),
    spacer: () => el('li'),
    keep: () => [ctx.roving, ctx.dragged],
    // A one-line `.row` in sidebar.css, as drawn.
    rowHeight: 29,
  });

  /** Moves the tree's tab stop to the row of `id`. */
  function setRoving(id: string): void {
    if (ctx.roving === id) return;
    const before = ctx.roving === undefined ? undefined : list.row(ctx.roving);
    if (before) before.tabIndex = -1;
    ctx.roving = id;
    const row = list.row(id);
    if (row) row.tabIndex = 0;
  }

  /** Alt+Shift and an arrow moves the page: up, down, into the page above, out. */
  async function moveByKey(event: KeyboardEvent, id: string): Promise<void> {
    event.preventDefault();
    // Among the pages the tree shows: hidden ones are no neighbours.
    const target = keyboardMove(
      shownPages(ctx),
      id,
      MOVE_KEYS[event.key as keyof typeof MOVE_KEYS],
    );
    if (target) await actions.movePage(id, target);
  }

  /** Left and Right fold and unfold, or go to the parent or first subpage. */
  function foldByKey(
    event: KeyboardEvent,
    key: 'ArrowLeft' | 'ArrowRight',
    id: string,
  ): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = foldKey(ctx.rows, id, key);
    if (!step) return;
    event.preventDefault();
    if (step.do !== 'focus') return fold(step.id, step.do === 'fold');
    const row = ctx.rows.find((r) => r.page.id === step.id);
    if (!row) return;
    setRoving(step.id);
    list.reveal(step.id)?.focus();
  }

  async function onItemKey(event: KeyboardEvent, id: string): Promise<void> {
    const { rows } = ctx;
    const at = rows.findIndex((row) => row.page.id === id);
    const focusItem = (row: TreeRow | undefined) => {
      if (!row) return;
      event.preventDefault();
      setRoving(row.page.id);
      list.reveal(row.page.id)?.focus();
    };

    if (movesPage(event)) return moveByKey(event, id);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
      return foldByKey(event, event.key, id);
    switch (event.key) {
      case 'F2':
        event.preventDefault();
        return actions.rename(id);
      case 'ArrowDown':
        return focusItem(rows[at + 1]);
      case 'ArrowUp':
        return focusItem(rows[at - 1]);
      case 'Home':
        return focusItem(rows[0]);
      case 'End':
        return focusItem(rows.at(-1));
      case 'Enter':
        event.preventDefault();
        return open(id);
      case 'Delete':
        event.preventDefault();
        return actions.deletePage(id);
      case 'Insert':
      case '+':
        event.preventDefault();
        return actions.createPage(id);
    }
  }

  return {
    open,
    setRows: () => list.setItems(ctx.rows),
    row: (id) => list.row(id),
    reveal: (id) => list.reveal(id),
  };
}
