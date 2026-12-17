import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import { isMac } from '../shell.ts';
import { didAction } from '../tips/actions.ts';
import { ChipSet } from './chip-set.ts';
import {
  chipLabel,
  filterSuggestions,
  type FilterSuggestion,
} from './filter-words.ts';
import {
  FILTER_NAMES,
  mergeFilters,
  readSearch,
  type FoundFilter,
  withFound,
  withoutSettled,
  type FilterName,
  type FilterProject,
  type SearchFilters,
} from '@ariadne/database';
import type { SearchSort } from '@ariadne/contracts';

/** What to search for: the words typed and what the search keeps to. */
export interface FilteredQuery {
  words: string;
  filters: SearchFilters;
  /** How the hits are ordered; best match first when left out. */
  sort?: SearchSort;
}

export interface FilterBarOptions {
  /** The search box. */
  input: HTMLInputElement;
  /** Projects `#Name` can pick; read each time the box is. */
  projects(): readonly FilterProject[];
  /** After a chip changed the filters: search again. */
  onChange(): void;
  /** A chip's name was pressed: open its values, under `chip`. */
  edit?(name: FilterName, chip: HTMLElement): void;
  now?: () => Date;
}

export interface FilterBar {
  /** The chips under the box. */
  readonly element: HTMLElement;
  /**
   * Reads the box: filters typed in full move out of it into chips.
   * Returns what to search for. Text after `>` is a command, never read.
   */
  read(): FilteredQuery;
  /**
   * Backspace at the start of the box takes the last chip off, Ctrl+Z
   * puts it back, and Tab picks the first project or day offered. True
   * when the key did one of those; the caller then searches again.
   */
  key(event: KeyboardEvent): boolean;
  /** Takes every chip off, for a palette opened anew, then puts `filters` on. */
  reset(filters?: SearchFilters): void;
  /**
   * Keeps the search to `kind` (a kind tab) or `project` (the scope chip),
   * or to every one when undefined; the caller then searches again.
   */
  narrow(name: 'kind' | 'project', filters: SearchFilters): void;
  /** The filters set as chips, without those still being typed. */
  readonly chosen: SearchFilters;
  /**
   * Sets filter `name` to what a menu picked, or takes it off when `next`
   * is none; the caller then searches again (`onChange` does).
   */
  choose(name: FilterName, next: SearchFilters | undefined): void;
  /** Takes one phrase, left-out word or `is:` flag off its list. */
  dropItem(name: 'phrases' | 'excluded' | 'is', item: string): void;
  /** How hits are ordered; best match when none. */
  sort: SearchSort | undefined;
}

/** Filters the window shows elsewhere: the kind as its tab, the project in the box. */
const SHOWN_ELSEWHERE: readonly FilterName[] = ['kind', 'project'];

/** The chips' DOM: chips and offers, and a line screen readers hear. */
function barElements() {
  const chips = el('div', { className: 'palette-chips' });
  const status = el('div', { className: 'visually-hidden' });
  status.setAttribute('role', 'status');
  const element = el('div', { className: 'palette-filters' }, chips, status);
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', 'Filters');
  element.hidden = true;
  return { element, chips, status };
}

/** A filter still being typed: it narrows, and the box holds its words. */
function typedChip(label: string): HTMLElement {
  const chip = el('span', { className: 'filter-chip', textContent: label });
  chip.dataset['pending'] = 'true';
  return chip;
}

/**
 * A filter in use: its name opens its values to change, and the × takes it
 * off. Neither takes the keys from the box.
 */
function editableChip(
  name: FilterName,
  label: string,
  parts: { edit(chip: HTMLElement): void; remove(): void; focusBox(): void },
): HTMLElement {
  const chip = el('span', { className: 'search-chip' });
  chip.dataset['filter'] = name;
  const change = button('', () => parts.edit(change), {
    className: 'search-chip-edit',
    tabIndex: -1,
  });
  change.title = 'Change filter';
  change.setAttribute('aria-label', `Change filter ${label}`);
  change.append(el('span', { textContent: label }));
  const remove = button('', parts.remove, {
    className: 'search-chip-remove',
    tabIndex: -1,
  });
  remove.title = 'Remove filter';
  remove.setAttribute('aria-label', `Remove filter ${label}`);
  remove.append(icon('close'));
  for (const press of [change, remove]) {
    press.addEventListener('mousedown', (event) => event.preventDefault());
    // A menu closing hands the keys back here, and on to the box.
    press.addEventListener('focus', () => parts.focusBox());
  }
  chip.append(change, remove);
  return chip;
}

/** A kind, project or day offered; picking it keeps focus in the box. */
function offerChip(
  { label, hint }: FilterSuggestion,
  pick: () => void,
): HTMLButtonElement {
  const offer = button(label, pick);
  offer.className = 'palette-suggestion';
  if (hint) offer.title = hint;
  offer.addEventListener('mousedown', (event) => event.preventDefault());
  return offer;
}

/**
 * Takes the words an offer stands for out of the box, and types in the
 * name of a filter when that is what it offers (`status:`).
 */
function typeOffer(input: HTMLInputElement, offer: FilterSuggestion): void {
  if (offer.from !== undefined) {
    const kept = input.value.slice(0, offer.from).trimEnd();
    input.value = kept ? `${kept} ` : '';
  }
  if (offer.text !== undefined) input.value += offer.text;
}

/** Moves the filters typed in full out of the box into chips, in the order typed. */
function settleFound(
  input: HTMLInputElement,
  set: ChipSet,
  found: readonly FoundFilter[],
): void {
  const settled = found.filter((each) => each.settled);
  if (settled.length === 0) return;
  // In the order typed, so Backspace takes the last one typed.
  for (const each of settled) set.set(each.filters);
  didAction('search-filter-typed');
  const text = input.value;
  const caret = input.selectionEnd ?? text.length;
  const left = withoutSettled(text, found, caret);
  input.value = left.text;
  input.setSelectionRange(left.caret, left.caret);
}

/** The box's chip keys: Tab takes an offer, Backspace at the start a chip off, Ctrl+Z back. */
function chipKeyHandler(parts: {
  input: HTMLInputElement;
  set: ChipSet;
  take(name: FilterName): void;
  announce(words: string): void;
  label(name: FilterName): string;
  /** The first project or day offered for what is typed. */
  offered(): FilterSuggestion | undefined;
  pick(suggestion: FilterSuggestion): void;
}): (event: KeyboardEvent) => boolean {
  const { input, set } = parts;
  return (event) => {
    // Tab picks the first project or day offered.
    const first = parts.offered();
    if (event.key === 'Tab' && !event.shiftKey && first?.from !== undefined) {
      parts.pick(first);
      return true;
    }
    const last = set.order.at(-1);
    const atStart = input.selectionStart === 0 && input.selectionEnd === 0;
    if (event.key === 'Backspace' && atStart && last !== undefined) {
      parts.take(last);
      return true;
    }
    const mod = isMac() ? event.metaKey : event.ctrlKey;
    if (!mod || event.shiftKey || event.key.toLowerCase() !== 'z') return false;
    const name = set.undo(input.value);
    if (name === undefined) return false;
    parts.announce(`${parts.label(name)} filter back.`);
    return true;
  };
}

/**
 * The filter chips under the search box: the filters in use, each with a
 * ×, then the projects or days offered while `#`, `after:` or `before:` is
 * typed. The kind and project show as the window's tab and scope chip.
 */
export function createFilterBar(options: FilterBarOptions): FilterBar {
  const { input } = options;
  const now = () => options.now?.() ?? new Date();
  const { element, chips, status } = barElements();
  const set = new ChipSet();
  /** Read from the box but still being typed: shown, not yet chips. */
  let pending: SearchFilters = {};
  let suggestions: FilterSuggestion[] = [];
  let sort: SearchSort | undefined;
  const undoKey = () => (isMac() ? 'Cmd+Z' : 'Ctrl+Z');
  const label = (name: FilterName, filters = set.filters) =>
    chipLabel(name, filters, now());

  function take(name: FilterName): void {
    status.textContent = `${label(name)} filter removed. Press ${undoKey()} to put it back.`;
    set.take(name, input.value);
  }

  /** A press takes filter `name` off and searches again. */
  function takeOff(name: FilterName): void {
    take(name);
    input.focus();
    options.onChange();
  }

  function pick(suggestion: FilterSuggestion): void {
    typeOffer(input, suggestion);
    if (suggestion.filters) {
      set.set(suggestion.filters);
      didAction('search-chip-picked');
    }
    input.focus();
    options.onChange();
  }

  function render(): void {
    const inUse = set.order
      .filter((name) => !SHOWN_ELSEWHERE.includes(name))
      .map((name) =>
        editableChip(name, label(name), {
          edit: (chip) => options.edit?.(name, chip),
          remove: () => takeOff(name),
          focusBox: () => input.focus(),
        }),
      );
    const typing = FILTER_NAMES.filter((name) => pending[name]).map((name) =>
      typedChip(label(name, pending)),
    );
    chips.replaceChildren(
      ...inUse,
      ...typing,
      ...suggestions.map((offer) => offerChip(offer, () => pick(offer))),
    );
    element.hidden = chips.childElementCount === 0;
  }

  /** Backspace at the start of the box takes the last chip off; Ctrl+Z puts it back. */
  const chipKeys = chipKeyHandler({
    input,
    set,
    take,
    announce: (words) => (status.textContent = words),
    label,
    offered: () => suggestions[0],
    pick,
  });

  function read(): FilteredQuery {
    const text = input.value;
    if (text.trimStart().startsWith('>')) {
      pending = {};
      suggestions = [];
      element.hidden = true;
      return { words: text, filters: {} };
    }
    const projects = options.projects();
    const found = readSearch(text, { dated: { projects, now: now() } });
    settleFound(input, set, found.found);
    pending = withFound(
      {},
      found.found.filter((each) => !each.settled),
    );
    const filters = mergeFilters(set.filters, pending);
    suggestions = filterSuggestions(input.value, { projects, now: now() });
    render();
    return { words: found.words, filters, ...(sort ? { sort } : {}) };
  }

  return {
    element,
    read,
    key: (event) => !event.altKey && chipKeys(event),
    reset(filters) {
      sort = undefined;
      set.clear();
      if (filters) set.set(filters);
      pending = {};
      status.textContent = '';
    },
    narrow: (name, filters) =>
      filters[name] === undefined
        ? set.take(name, input.value)
        : set.set(filters),
    get chosen() {
      return set.filters;
    },
    choose(name, next) {
      if (next === undefined) take(name);
      else {
        // A single value replaces the one there; a list adds to it.
        set.set(next, { inPlace: true });
        didAction('search-chip-picked');
      }
      options.onChange();
    },
    dropItem(name, item) {
      status.textContent = `${item} filter removed. Press ${undoKey()} to put it back.`;
      set.takeItem(name, item, input.value);
      options.onChange();
    },
    get sort() {
      return sort;
    },
    set sort(next) {
      sort = next;
    },
  };
}
