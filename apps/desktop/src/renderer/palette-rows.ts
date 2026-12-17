import { MATCH_END, MATCH_START, TASK_STATUS_LABELS } from '@ariadne/contracts';
import { prependIcon } from './page-icons/icon-label.ts';
import { el } from './dom.ts';
import { icon, type IconName } from './icons.ts';
import type { PaletteHit } from './palette-hits.ts';
import type { PaletteOptions } from './palette.ts';
import { hitDate } from './search-window/hit-date.ts';
import { hasActions } from './search-window/result-actions.ts';
import { countText, type KindTab } from './search-window/kinds.ts';
import type { ShowAll } from './search-window/result-groups.ts';
import { STATUS_ICONS } from './task-marks/mark-icons.ts';

/** A piece of a search snippet, marked when it is a matched word. */
export interface SnippetPart {
  text: string;
  match: boolean;
}

/** Splits a host snippet into plain and matched parts, for safe rendering. */
export function snippetParts(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  let match = false;
  let text = '';
  const push = () => {
    if (text) parts.push({ text, match });
    text = '';
  };
  for (const char of snippet) {
    if (char === MATCH_START) {
      push();
      match = true;
    } else if (char === MATCH_END) {
      push();
      match = false;
    } else {
      text += char;
    }
  }
  push();
  return parts;
}

/** Puts `marked`'s text into `into`, each matched word in a `<mark>`. */
function appendMarked(into: HTMLElement, marked: string): void {
  for (const part of snippetParts(marked)) {
    if (part.match) {
      const mark = document.createElement('mark');
      mark.textContent = part.text;
      into.append(mark);
    } else {
      into.append(part.text);
    }
  }
}

/**
 * Runs `act` when the primary button is pressed and released on `target`.
 * Other buttons do nothing, and leaving before release cancels the press.
 * The box keeps focus throughout, so the page opens from where you typed.
 */
function onPrimaryPress(target: HTMLElement, act: () => void): void {
  let pressed = false;
  target.addEventListener('mousedown', (event) => {
    event.preventDefault();
    pressed = event.button === 0;
  });
  target.addEventListener('mouseleave', () => {
    pressed = false;
  });
  target.addEventListener('mouseup', (event) => {
    const was = pressed;
    pressed = false;
    if (was && event.button === 0) act();
  });
}

const graphemes = new Intl.Segmenter();

/** Let CSS clip the middle without measuring every row on each keystroke. */
export function placeLine(place: string): HTMLElement {
  const middle =
    graphemes.segment(place).containing(Math.floor(place.length / 2))?.index ??
    0;
  return el(
    'span',
    { className: 'hit-place', title: place },
    el('span', { textContent: place.slice(0, middle) }),
    el('span', {}, el('span', { textContent: place.slice(middle) })),
  );
}

/** Each kind's mark at a row's start; a task shows its status instead. */
const KIND_ICONS: Record<PaletteHit['kind'], IconName | undefined> = {
  page: 'pages',
  task: 'tasks',
  command: undefined,
  tab: 'browser',
  site: 'link',
  event: 'calendar',
  mail: 'mail',
  chat: 'chat',
  run: 'agents',
  file: 'file',
};

/**
 * Tags a heading already says (a row under Mail is mail), kept for
 * screen readers; the others (Archived, Bookmark, Visited) show.
 */
const KIND_TAGS = new Set(['Mail', 'Chat', 'Run', 'Event', 'Tab', 'In files']);

/** The mark at a row's start: a page's own icon, a task's status, else its kind. */
function leadMark(
  hit: PaletteHit,
  pageIcon: (id: string) => string,
): HTMLElement {
  const lead = el('span', { className: 'hit-lead' });
  const own = hit.kind === 'page' ? pageIcon(hit.id) : '';
  if (own) prependIcon(lead, own);
  else if (hit.kind === 'task' && hit.status)
    lead.append(icon(STATUS_ICONS[hit.status]));
  else {
    const kind = KIND_ICONS[hit.kind];
    if (kind) lead.append(icon(kind));
  }
  return lead;
}

/** Rows whose snippet says where or when they are (an address, a time): it stays on the title's line. */
const SNIPPET_IN_LINE = new Set<PaletteHit['kind']>(['tab', 'site', 'event']);

/**
 * What follows the title on its line: a task's key and status, marks, where
 * it lives, and a tab's or site's address or an event's time.
 */
function metaLine(hit: PaletteHit): HTMLElement {
  const meta = el('span', { className: 'hit-meta' });
  if (hit.key)
    meta.append(el('span', { className: 'hit-key', textContent: hit.key }));
  if (hit.status)
    meta.append(el('span', { textContent: TASK_STATUS_LABELS[hit.status] }));
  const shownTag = hit.tag && !KIND_TAGS.has(hit.tag) ? hit.tag : undefined;
  if (hit.related)
    meta.append(
      el('span', { className: 'hit-related', textContent: 'Related' }),
    );
  if (shownTag) {
    const tag = el('span', { className: 'hit-tag', textContent: shownTag });
    tag.setAttribute('aria-hidden', 'true');
    meta.append(tag);
  }
  if (hit.place) meta.append(placeLine(hit.place));
  if (hit.snippet && SNIPPET_IN_LINE.has(hit.kind)) {
    const where = el('span', { className: 'hit-where' });
    appendMarked(where, hit.snippet);
    meta.append(where);
  }
  return meta;
}

/** The row's end: its key hints while the keys are on it, else its date or command key. */
function rowEnd(hit: PaletteHit, active: boolean): HTMLElement | undefined {
  if (hit.shortcut)
    return el('kbd', { className: 'hit-shortcut', textContent: hit.shortcut });
  if (active) {
    const keys = el(
      'span',
      { className: 'hit-keys' },
      el('kbd', { textContent: '↵' }),
      ' Open',
      ...(hasActions(hit)
        ? [' ', el('kbd', { textContent: '→' }), ' Actions']
        : []),
    );
    keys.setAttribute('aria-hidden', 'true');
    return keys;
  }
  const when = hit.date ? hitDate(hit.date) : '';
  if (hit.date && when) {
    const date = el('span', { className: 'hit-date', textContent: when });
    date.title = new Date(hit.date).toLocaleString();
    return date;
  }
  return undefined;
}

/** Join on an event with a call: pressed alone, or Alt+Enter from the box. */
function joinButton(index: number, choose: Choose): HTMLElement {
  // The box keeps the keyboard. An option in a listbox can't contain
  // another focusable control, so expose the same action on Alt+Enter.
  const join = el(
    'span',
    { className: 'hit-join', title: 'Join call (Alt+Enter)' },
    'Join ',
    el('kbd', { textContent: 'Alt+Enter' }),
  );
  join.setAttribute('aria-hidden', 'true');
  // Stop the row around it from also starting a press.
  join.addEventListener('mousedown', (event) => event.stopPropagation());
  onPrimaryPress(join, () => choose(index, 'join'));
  return join;
}

type Choose = (index: number, action?: 'open' | 'join') => void;

/** A row's ⋯ at its end: shown on hover, a way to its actions for the mouse. */
function moreButton(index: number, menu: (index: number) => void): HTMLElement {
  const more = el('span', { className: 'hit-more', title: 'Actions' });
  more.append(icon('more'));
  more.setAttribute('aria-hidden', 'true');
  // Stop the row around it from also starting a press.
  more.addEventListener('mousedown', (event) => {
    event.stopPropagation();
    event.preventDefault();
  });
  more.addEventListener('click', () => menu(index));
  return more;
}

/** One result row, the `index`th; pressing it chooses that hit. */
function hitItem(
  hit: PaletteHit,
  { index, active }: { index: number; active: boolean },
  on: {
    pageIcon(id: string): string;
    choose: Choose;
    menu(index: number): void;
  },
): HTMLLIElement {
  const { pageIcon, choose, menu } = on;
  const item = el('li', { id: `palette-hit-${index}` });
  item.setAttribute('role', 'option');
  item.setAttribute('aria-selected', String(active));
  item.dataset.kind = hit.kind;
  if (hit.related) item.dataset.related = 'true';
  // Read out too: a command and a page can have the same words.
  if (hit.kind === 'command') item.setAttribute('aria-description', 'Command');
  if (hit.tag) item.setAttribute('aria-description', hit.tag);
  const title = el('span', { className: 'hit-title' });
  if (hit.titleMatch) appendMarked(title, hit.titleMatch);
  else title.textContent = hit.title || 'Untitled';
  const line = el('span', { className: 'hit-line' }, title, metaLine(hit));
  item.append(leadMark(hit, pageIcon), line);
  const end = rowEnd(hit, active);
  if (hasActions(hit)) {
    // Right-click and ⋯ show the row's actions in place.
    item.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      menu(index);
    });
    item.append(
      el(
        'span',
        { className: 'hit-end' },
        ...(end ? [end] : []),
        moreButton(index, menu),
      ),
    );
  } else if (end) item.append(end);
  // Words that matched in the body, when the title says nothing of them;
  // a line found inside a file always.
  const body =
    !SNIPPET_IN_LINE.has(hit.kind) && (!hit.titleMatch || hit.kind === 'file');
  if (hit.snippet && body) {
    const snippet = el('span', { className: 'hit-snippet' });
    appendMarked(snippet, hit.snippet);
    item.append(snippet);
  }
  if (hit.event?.callUrl) {
    item.setAttribute(
      'aria-description',
      'Event. Press Alt+Enter to join the call.',
    );
    item.append(joinButton(index, choose));
  }
  onPrimaryPress(item, () => choose(index));
  return item;
}

/** A group's heading, with Show all N when it lists fewer than there are. */
function groupHead(
  id: string,
  section: string,
  showAll: ShowAll | undefined,
  pickTab: (tab: KindTab) => void,
): HTMLElement {
  const name = el('div', { id, textContent: section });
  // The group says its name; the text alone would say it twice.
  name.setAttribute('aria-hidden', 'true');
  const head = el('div', { className: 'palette-heading' }, name);
  if (showAll) {
    const all = el(
      'button',
      { type: 'button', className: 'palette-show-all', tabIndex: -1 },
      `Show all ${countText(showAll.count)}`,
      icon('chevronRight'),
    );
    all.setAttribute(
      'aria-label',
      `Show all ${countText(showAll.count)} in ${section}`,
    );
    all.addEventListener('mousedown', (event) => event.preventDefault());
    all.addEventListener('click', () => pickTab(showAll.tab));
    head.append(all);
  }
  return head;
}

/**
 * Rows as the list holds them: those under a heading (Recent, Top result,
 * Pages) in a group named by it, so screen readers say it too; others as
 * they are.
 */
function grouped(
  hits: readonly PaletteHit[],
  rows: readonly HTMLLIElement[],
  heads: { showAll: ReadonlyMap<string, ShowAll>; pickTab(tab: KindTab): void },
): HTMLLIElement[] {
  const items: HTMLLIElement[] = [];
  let group: HTMLUListElement | undefined;
  hits.forEach((hit, index) => {
    const row = rows[index]!;
    const { section } = hit;
    if (!section) {
      group = undefined;
      items.push(row);
      return;
    }
    if (!group || hits[index - 1]?.section !== section) {
      const id = `palette-section-${items.length}`;
      const item = el('li', { className: 'palette-section' });
      item.setAttribute('role', 'group');
      item.setAttribute('aria-labelledby', id);
      group = el('ul');
      group.setAttribute('role', 'presentation');
      item.append(
        groupHead(id, section, heads.showAll.get(section), heads.pickTab),
        group,
      );
      items.push(item);
    }
    group.append(row);
  });
  return items;
}

export interface ResultsState {
  hits: PaletteHit[];
  active: number;
  note: string;
  showAll: ReadonlyMap<string, ShowAll>;
  pickTab(tab: KindTab): void;
  /** Shows the actions of the row at an index. */
  menu(index: number): void;
}

export function renderResults(
  options: Pick<PaletteOptions, 'list' | 'input' | 'pageIcon'>,
  state: ResultsState,
  emptyText: () => string,
  choose: Choose,
): void {
  const { list, input } = options;
  const { hits, active, note } = state;
  const rows = hits.map((hit, index) =>
    hitItem(
      hit,
      { index, active: index === active },
      { pageIcon: options.pageIcon, choose, menu: state.menu },
    ),
  );
  list.replaceChildren(...grouped(hits, rows, state));
  if (hits.length === 0 && !note) {
    const empty = el('li', {
      className: 'palette-empty',
      textContent: emptyText(),
    });
    empty.setAttribute('role', 'presentation');
    list.append(empty);
  }
  if (note) {
    const item = el('li', { className: 'palette-note', textContent: note });
    item.setAttribute('role', 'presentation');
    list.append(item);
  }
  input.setAttribute('aria-expanded', String(hits.length > 0));
  if (hits.length > 0) {
    input.setAttribute('aria-activedescendant', `palette-hit-${active}`);
    list
      .querySelector(`#palette-hit-${active}`)
      ?.scrollIntoView({ block: 'nearest' });
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}
