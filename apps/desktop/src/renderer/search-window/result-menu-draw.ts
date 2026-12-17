import { el } from '../dom.ts';
import type { ResultAction } from './result-actions.ts';

/** One level of the menu: a list of actions and the one the keys are on. */
export interface Level {
  title: string;
  actions: ResultAction[];
  active: number;
}

/** The menu's element: a heading over the list of actions; hidden. */
export function menuElements() {
  const head = el('div', { className: 'palette-actions-head' });
  const items = el('ul', {
    id: 'palette-actions-list',
    className: 'palette-actions-list',
  });
  items.setAttribute('role', 'listbox');
  items.setAttribute('aria-label', 'Actions');
  const element = el('div', { className: 'palette-actions' }, head, items);
  element.hidden = true;
  return { element, head, items };
}

/** What the heading says: the result, and the level below it. */
export function drawHead(
  head: HTMLElement,
  target: string,
  level: string | undefined,
): void {
  head.replaceChildren(
    el('span', {
      className: 'palette-actions-for',
      textContent: target || 'Untitled',
    }),
    ...(level
      ? [el('span', { className: 'palette-actions-level', textContent: level })]
      : []),
  );
}

/** One action as a row: its words, and its key or the › of a level below. */
function actionRow(action: ResultAction, index: number): HTMLElement {
  const row = el('li', {
    id: `palette-action-${index}`,
    className: 'palette-action',
  });
  row.setAttribute('role', 'option');
  if (action.danger) row.dataset['danger'] = 'true';
  if (action.separator && index > 0) row.dataset['separator'] = 'true';
  row.append(
    el('span', {
      className: 'palette-action-label',
      textContent: action.label,
    }),
  );
  if (action.keys)
    row.append(
      el('kbd', { className: 'palette-action-keys', textContent: action.keys }),
    );
  else if (action.more)
    row.append(
      el('span', { className: 'palette-action-more', textContent: '›' }),
    );
  // The box keeps the keys.
  row.addEventListener('mousedown', (event) => event.preventDefault());
  return row;
}

/** Fills `items` with a level's rows; `hover` and `press` take the pointer's. */
export function drawActions(
  items: HTMLElement,
  actions: readonly ResultAction[],
  on: { hover(index: number): void; press(index: number): void },
): void {
  items.replaceChildren(
    ...actions.map((action, index) => {
      const row = actionRow(action, index);
      row.addEventListener('mousemove', () => on.hover(index));
      row.addEventListener('click', () => on.press(index));
      return row;
    }),
  );
}

/** Marks the row at `at` as the one the keys are on; the box points at it. */
export function pointAt(
  items: HTMLElement,
  input: HTMLInputElement,
  at: number,
): void {
  [...items.children].forEach((row, index) =>
    row.setAttribute('aria-selected', String(index === at)),
  );
  const row = items.children[at];
  if (!row) return;
  input.setAttribute('aria-activedescendant', row.id);
  row.scrollIntoView({ block: 'nearest' });
}
