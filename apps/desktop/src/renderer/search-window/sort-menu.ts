import type { SearchSort } from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import { createMenuButton, type MenuChoice } from '../menu-button.ts';

/** What each order is called in the Sort menu, best match first. */
const SORTS: readonly { sort: SearchSort | undefined; label: string }[] = [
  { sort: undefined, label: 'Best match' },
  { sort: 'changed', label: 'Recently changed' },
  { sort: 'newest', label: 'Created, newest first' },
  { sort: 'oldest', label: 'Created, oldest first' },
];

interface SortChoice extends MenuChoice {
  sort: SearchSort | undefined;
}

export interface SortMenu {
  readonly button: HTMLButtonElement;
  /** Draws the order now chosen on the button. */
  render(sort: SearchSort | undefined): void;
}

/**
 * The Sort button at the end of the filter row (#1696): Best match,
 * Recently changed, Created newest or oldest first. Once another order is
 * chosen the button says which. Closing the menu gives the keys to the box.
 */
export function createSortMenu(options: {
  input: HTMLInputElement;
  /** The search window, which holds the menu. */
  host: HTMLElement;
  /** After an order was chosen: search again with it. */
  pick(sort: SearchSort | undefined): void;
}): SortMenu {
  const { input } = options;
  let current: SearchSort | undefined;
  const label = el('span');
  const sortButton = button('', () => undefined, {
    className: 'quiet small palette-tool palette-sort',
    tabIndex: -1,
  });
  sortButton.append(icon('sort'), label, icon('chevronDown'));
  sortButton.addEventListener('mousedown', (event) => event.preventDefault());
  const list = el('div', { className: 'menu' });
  list.hidden = true;
  options.host.append(list);
  const menu = createMenuButton<SortChoice>({
    button: sortButton,
    menu: list,
    label: 'Sort by',
    floating: true,
    choices: () =>
      SORTS.map(({ sort, label: text }) => ({
        sort,
        label: text,
        checked: sort === current,
      })),
    choose: ({ sort }) => {
      options.pick(sort);
      input.focus();
    },
  });
  sortButton.addEventListener('focus', () => {
    if (!menu.isOpen) input.focus();
  });

  function render(sort: SearchSort | undefined): void {
    current = sort;
    const text = SORTS.find((each) => each.sort === sort)?.label ?? '';
    label.textContent = sort ? text : 'Sort';
    sortButton.dataset['sorted'] = String(sort !== undefined);
    sortButton.setAttribute('aria-label', `Sort by, now ${text}`);
  }
  render(undefined);
  return { button: sortButton, render };
}
