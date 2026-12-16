/**
 * A smart section of the sidebar (#1227): a saved search of the project's
 * pages or tasks, listed as rows. It shows at most ten, with a See all row
 * that opens the same search in the palette, and its ⋯ menu edits or removes
 * it. What it finds comes from `search-watch.ts`; this draws it.
 */
import { MAX_SMART_ROWS } from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import { createMenuButton, type MenuChoice } from '../menu-button.ts';
import { fillNavRow } from '../nav-row.ts';
import { plural } from '../plural.ts';
import type { SearchPart, SearchResult } from './search-watch.ts';

/** What a smart section lets the window do. */
export interface SearchActions {
  openPage(id: string): void;
  openTask(id: string): void;
  /** Opens the palette on this search. */
  seeAll(part: SearchPart): void;
  edit(part: SearchPart): void;
  remove(part: SearchPart): void;
  /** Looks again after a failed search. */
  retry(): void;
}

/** What the section reads: the answer to its search, once it has one. */
export interface SearchState {
  result: SearchResult | undefined;
}

interface MenuEntry extends MenuChoice {
  run: 'edit' | 'remove';
}

/** The heading: the title opens the search in full, ⋯ edits or removes it. */
function head(part: SearchPart, actions: SearchActions): HTMLElement {
  const open = button('', () => actions.seeAll(part));
  open.className = 'section-fold';
  open.append(
    el('span', { className: 'section-name', textContent: part.title }),
  );
  open.title = `${part.title}\nSee all results in search`;
  open.dataset['focusKey'] = `search:${part.id}:open`;
  const title = el('h2', { className: 'sidebar-heading' }, open);
  const more = button('', () => {});
  more.className = 'section-add';
  more.append(icon('more'));
  more.setAttribute('aria-label', `${part.title}: edit or remove`);
  more.title = 'Edit or remove this search';
  more.dataset['focusKey'] = `search:${part.id}:more`;
  const menu = el('div', { className: 'menu' });
  createMenuButton<MenuEntry>({
    button: more,
    menu,
    label: part.title,
    floating: true,
    choices: () => [
      { label: 'Edit search…', run: 'edit' },
      { label: 'Remove from sidebar', run: 'remove', separator: true },
    ],
    choose: (choice) => actions[choice.run](part),
  });
  return el('div', { className: 'section-head' }, title, more, menu);
}

/** A page or task the search found. */
function resultRow(
  part: SearchPart,
  hit: { id: string; title: string },
  actions: SearchActions,
): HTMLButtonElement {
  const row = button('', () =>
    part.kind === 'page' ? actions.openPage(hit.id) : actions.openTask(hit.id),
  );
  row.className = 'nav-row part-row';
  fillNavRow(
    row,
    part.kind === 'page' ? 'pages' : 'tasks',
    hit.title.trim() || 'Untitled',
  );
  row.title = hit.title;
  row.dataset['focusKey'] = `search:${part.id}:${hit.id}`;
  // A dot says an agent is working in the page.
  if (part.kind === 'page') row.dataset['working'] = `page:${hit.id}`;
  return row;
}

/** A line of the section that is not a result: still looking, nothing found. */
function note(text: string, ...more: HTMLElement[]): HTMLElement {
  return el(
    'div',
    { className: 'part-empty' },
    el('span', { textContent: text }),
    ...more,
  );
}

/** The smart section of `part`. */
export function drawSearch(
  part: SearchPart,
  { result }: SearchState,
  actions: SearchActions,
): HTMLElement {
  const rows: HTMLElement[] = [];
  if (result === undefined) rows.push(note('Searching…'));
  else if (result === 'failed') {
    const again = button('Try again', actions.retry);
    again.className = 'part-retry';
    again.dataset['focusKey'] = `search:${part.id}:retry`;
    rows.push(note('Couldn’t search just now.', again));
  } else if (result.rows.length === 0) {
    rows.push(
      note(
        part.kind === 'page' ? 'No pages match yet.' : 'No tasks match yet.',
      ),
    );
  } else {
    for (const hit of result.rows.slice(0, MAX_SMART_ROWS))
      rows.push(resultRow(part, hit, actions));
    if (result.rows.length > MAX_SMART_ROWS) {
      const all = button('', () => actions.seeAll(part));
      all.className = 'nav-row part-row';
      fillNavRow(all, 'search', 'See all');
      all.title = `See all results for ${part.title} in search`;
      all.dataset['focusKey'] = `search:${part.id}:all`;
      rows.push(all);
    }
  }
  const list = el('div', { className: 'part-rows' }, ...rows);
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', part.title);
  list.setAttribute(
    'aria-description',
    result && result !== 'failed'
      ? plural(Math.min(result.rows.length, MAX_SMART_ROWS), 'result')
      : '',
  );
  return el(
    'div',
    { className: 'part-section part-search' },
    head(part, actions),
    list,
  );
}

/** What changes the drawing, as a string, so the section draws again only then. */
export function searchKey(part: SearchPart, { result }: SearchState): string {
  return JSON.stringify([
    part.title,
    part.kind,
    part.words,
    part.since,
    result === undefined || result === 'failed'
      ? (result ?? 'loading')
      : result.rows,
  ]);
}
