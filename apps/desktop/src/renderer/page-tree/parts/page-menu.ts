import { currentView } from '../../current-view.ts';
import { el } from '../../dom.ts';
import { setIcon } from '../../icons.ts';
import {
  createMenu,
  createMenuButton,
  placeMenu,
  type MenuChoice,
} from '../../menu-button.ts';
import { $ } from '../../shell.ts';
import { addResultActions } from '../../search-window/result-actions.ts';
import type { TreeContext } from './context.ts';
import type { TreePageActions } from './page-actions.ts';
import { showPageCounts } from './page-counts.ts';
import {
  createPageChoices,
  type Choice,
  type FavouriteStars,
} from './page-choices.ts';
import type { TreeList } from './tree-list.ts';

/** One entry of the menu, with the action it runs. */
interface Entry extends MenuChoice {
  choice: Choice;
}

/** The sidebar's Favourites, as the page menu stars and unstars pages. */
export function pageStars(shortcuts: {
  isStarred(target: { kind: 'page'; id: string }): boolean;
  toggle(target: { kind: 'page'; id: string }): Promise<void>;
}): FavouriteStars {
  return {
    isStarred: (id) => shortcuts.isStarred({ kind: 'page', id }),
    toggle: (id) => shortcuts.toggle({ kind: 'page', id }),
  };
}

/** The header, a tree row and Ctrl+K use the same actions, each on its own page. */
export function createPageMenu(
  ctx: TreeContext,
  actions: TreePageActions,
  list: TreeList,
  stars: () => FavouriteStars,
) {
  const { shell } = ctx;
  const article = $('#page');
  const button = $<HTMLButtonElement>('#page-actions');
  setIcon(button, 'more', 'Page actions');
  const { choices, closeDialog } = createPageChoices(ctx, actions, list, stars);
  /** The menu's entries for page `id`. */
  const choicesFor = (id: string | undefined): Entry[] =>
    choices
      .filter((choice) => !id || !choice.applies || choice.applies(id))
      .map((choice) => ({
        label: choice.label(id ?? ''),
        choice,
        ...(choice.shortcut ? { shortcut: choice.shortcut } : {}),
        ...(choice.separator ? { separator: true } : {}),
      }));
  const run = (choice: Choice, id?: string) => {
    if (id && shell.connected && shell.pagesById.has(id))
      shell.run(Promise.resolve(choice.run(id)));
  };
  for (const choice of choices) {
    shell.commands.add({
      id: 'page.' + choice.id,
      title: choice.title,
      keywords: [choice.label('')],
      enabled: () =>
        shell.connected &&
        currentView() === 'page' &&
        !article.hidden &&
        !!shell.current &&
        (choice.applies?.(shell.current.id) ?? true),
      run: () => run(choice, shell.current?.id),
    });
  }
  // Search results that are pages offer the same menu, run without opening.
  addResultActions((hit) =>
    hit.kind === 'page' && shell.pagesById.has(hit.id)
      ? choicesFor(hit.id).map(({ label, choice, shortcut, separator }) => ({
          label,
          ...(shortcut ? { keys: shortcut } : {}),
          ...(separator ? { separator } : {}),
          ...(choice.opens ? { leaves: true } : {}),
          ...(choice.id === 'trash' ? { danger: true } : {}),
          run: () => run(choice, hit.id),
        }))
      : undefined,
  );
  let headerId: string | undefined;
  const menu = el('div', { className: 'menu page-action-menu' });
  button.after(menu);
  const header = createMenuButton({
    button,
    menu,
    label: 'Page actions',
    floating: true,
    opened: () => showPageCounts(menu, shell.current?.editor),
    choices: () => {
      headerId = shell.current?.id;
      return choicesFor(headerId);
    },
    choose: ({ choice }) => {
      button.focus();
      run(choice, headerId);
    },
  });
  const rowMenu = treeMenu(ctx, list, choicesFor, run);
  return {
    /** Opens page `id`'s menu beside `from`, its ⋯ button or its row. */
    openFor: rowMenu.openFor,
    render() {
      if (header.isOpen && headerId !== shell.current?.id) header.close();
      rowMenu.render();
    },
    setConnected(connected: boolean) {
      button.disabled = !connected;
      if (!connected) {
        header.close();
        rowMenu.close();
        closeDialog();
      }
    },
  };
}
function treeMenu(
  ctx: TreeContext,
  list: TreeList,
  choicesFor: (id: string) => Entry[],
  run: (choice: Choice, id: string) => void,
) {
  const { shell, tree } = ctx;
  const element = el('div', { className: 'menu page-action-menu' });
  element.setAttribute('aria-label', 'Page actions');
  document.body.append(element);
  let rowId = '';
  const rowMenu = createMenu<Entry>({
    menu: element,
    choices: () => choicesFor(rowId),
    opener: () => list.row(rowId),
    choose: ({ choice }) => {
      list.row(rowId)?.focus();
      run(choice, rowId);
    },
    closed: () => {
      // The menu marked the row open; its fold says what it really is.
      const row = list.row(rowId);
      const shown = ctx.rows.find((r) => r.page.id === rowId);
      if (shown?.hasChildren)
        row?.setAttribute('aria-expanded', String(shown.expanded));
      else row?.removeAttribute('aria-expanded');
    },
  });
  /** Opens the menu for the row of `id`, beside `anchor` or at the pointer. */
  function openFor(id: string, anchor: Element, at?: MouseEvent) {
    const row = list.row(id);
    if (!row || !shell.connected) return;
    rowMenu.close(false);
    rowId = id;
    row.focus();
    rowMenu.open();
    placeMenu(element, anchor, at);
  }
  function open(event: MouseEvent | KeyboardEvent) {
    const row = (event.target as Element).closest<HTMLElement>(
      '[role="treeitem"]',
    );
    if (!row?.dataset.id || !shell.connected) return;
    event.preventDefault();
    openFor(
      row.dataset.id,
      row,
      event instanceof MouseEvent ? event : undefined,
    );
  }
  tree.addEventListener('contextmenu', open);
  tree.addEventListener('keydown', (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
      open(event);
  });
  return {
    openFor,
    render() {
      if (rowMenu.isOpen && !list.row(rowId)) rowMenu.close(false);
    },
    close: () => rowMenu.close(true),
  };
}
