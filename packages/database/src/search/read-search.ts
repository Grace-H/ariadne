import {
  localDay,
  MAX_QUERY_TERMS,
  SEARCH_IS,
  TASK_PRIORITIES,
  type SearchDay,
  type SearchIs,
  type SearchKind,
  type SearchProject,
  type TaskPriority,
  type TaskStatus,
} from '@ariadne/contracts';
import { projectAt, projectWords } from './project-words.ts';
import { readSearchDay } from './search-dates.ts';

/** A project a search can keep to with `#Name`. */
export type FilterProject = SearchProject;

/** A day a search starts or ends at, and the words that named it. */
type FilterDay = SearchDay;

/** What a search is narrowed to. Each can be left out. */
export interface SearchFilters {
  kind?: SearchKind;
  project?: FilterProject;
  after?: FilterDay;
  before?: FilterDay;
  /** `"exact phrase"`, each as typed. */
  phrases?: string[];
  /** `-word`, each as typed. */
  excluded?: string[];
  /** `in:title`. */
  titleOnly?: true;
  /** `status:doing`: a task's stage. */
  status?: TaskStatus;
  /** `priority:high`. */
  priority?: TaskPriority;
  /** `from:anna`: a sender's name or address, or part of it. */
  from?: string;
  /** `created:last week`: made on that day or later. */
  created?: FilterDay;
  /** `is:open`, `is:starred`..., each as typed. */
  is?: SearchIs[];
}

export type FilterName = keyof SearchFilters;

/** Each filter's name, in the order chips show them. */
export const FILTER_NAMES: readonly FilterName[] = [
  'kind',
  'project',
  'after',
  'before',
  'phrases',
  'excluded',
  'titleOnly',
  'status',
  'priority',
  'from',
  'created',
  'is',
];

/** `items` added to those `kept`, each once (letters of any case alike). */
function added<T extends string>(
  kept: readonly T[] | undefined,
  items: readonly T[] | undefined,
): T[] | undefined {
  if (!items) return undefined;
  const have = kept ?? [];
  const fresh = items.filter(
    (word) => !have.some((each) => each.toLowerCase() === word.toLowerCase()),
  );
  return [...have, ...fresh].slice(0, MAX_QUERY_TERMS);
}

/**
 * `next` laid over `filters`: a later kind, project, day or value wins, and
 * phrases, excluded words and `is:` flags add to the ones there (once each).
 */
export function mergeFilters(
  filters: SearchFilters,
  next: SearchFilters,
): SearchFilters {
  const merged: SearchFilters = { ...filters };
  for (const name of FILTER_NAMES) {
    if (name === 'phrases' || name === 'excluded' || name === 'is') continue;
    const value = next[name];
    if (value !== undefined) Object.assign(merged, { [name]: value });
  }
  const phrases = added(filters.phrases, next.phrases);
  if (phrases) merged.phrases = phrases;
  const excluded = added(filters.excluded, next.excluded);
  if (excluded) merged.excluded = excluded;
  const flags = added(filters.is, next.is);
  if (flags) merged.is = flags;
  return merged;
}

/** The words that narrow to each kind, as typed before `:`. */
const KIND_WORDS: Record<string, SearchKind> = {
  page: 'page',
  pages: 'page',
  task: 'task',
  tasks: 'task',
  mail: 'mail',
  event: 'event',
  events: 'event',
  chat: 'chat',
  chats: 'chat',
  run: 'run',
  runs: 'run',
  file: 'file',
  files: 'file',
  tab: 'tab',
  tabs: 'tab',
  web: 'web',
  site: 'web',
  sites: 'web',
};

/** A filter read from the text, and where its words are. */
export interface FoundFilter {
  filters: SearchFilters;
  /** Where its words start and end in the text. */
  start: number;
  end: number;
  /**
   * Typing can no longer change it: a space follows, and either no word to
   * come could make it longer (`#Cave` while a project `Cave Game` exists)
   * or the next word is typed in full and didn't.
   */
  settled: boolean;
}

export interface ReadFilters {
  /** In the order they come in the text; a later one of a name wins. */
  found: FoundFilter[];
  /** What to search for: the text without the filters' words. */
  words: string;
}

export interface ReadFiltersOptions {
  /**
   * Projects `#Name` can pick, and the day `after:` and `before:` count
   * from. Without both, only the words are read: `"phrase"`, `-word` and
   * `in:title`, which is all the host and an agent's call have.
   */
  dated?: { projects: readonly FilterProject[]; now: Date };
}

/**
 * Longest text read for filters; longer text is searched as typed. The
 * search box takes 500 characters.
 */
const MAX_FILTER_TEXT = 1_000;

/** A quoted run of the text, `"like this"` or `-"like this"`. */
interface Quoted {
  /** What is between the quotes, with spaces runs taken in. */
  text: string;
  /** `-` stood before the quote. */
  negated: boolean;
  /** The closing quote was typed. */
  closed: boolean;
}

/** A word of the text, where it is, and its lower-case form. */
interface Word {
  key: string;
  start: number;
  end: number;
  quoted?: Quoted;
  /** The word as typed, for values that keep their case (`from:Anna`). */
  raw: string;
}

const isSpace = (char: string) => /\s/.test(char);

/** The quoted run starting at `start`, if one does. */
function quotedAt(text: string, start: number): Word | undefined {
  const negated = text.charAt(start) === '-';
  const open = negated ? start + 1 : start;
  if (text.charAt(open) !== '"') return undefined;
  const close = text.indexOf('"', open + 1);
  const end = close < 0 ? text.length : close + 1;
  const inside = text.slice(open + 1, close < 0 ? text.length : close);
  return {
    key: text.slice(start, end).toLowerCase(),
    raw: text.slice(start, end),
    start,
    end,
    quoted: {
      text: inside.replace(/\s+/g, ' ').trim().slice(0, MAX_FILTER_TEXT),
      negated,
      closed: close >= 0,
    },
  };
}

/**
 * Splits on runs of whitespace in one pass, a quoted run of words being
 * one word; never a regex over the text. Every step moves on.
 */
function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  let i = 0;
  while (i < text.length) {
    if (isSpace(text.charAt(i))) {
      i += 1;
      continue;
    }
    const quoted = quotedAt(text, i);
    if (quoted) {
      words.push(quoted);
      i = quoted.end;
      continue;
    }
    let end = i + 1;
    // `from:"Anna Smith"` is one word: a quote straight after `from:`.
    if (text.slice(i, i + 6).toLowerCase() === 'from:"') {
      const close = text.indexOf('"', i + 6);
      end = close < 0 ? text.length : close + 1;
    }
    while (end < text.length && !isSpace(text.charAt(end))) end += 1;
    const raw = text.slice(i, end);
    words.push({ key: raw.toLowerCase(), raw, start: i, end });
    i = end;
  }
  return words;
}

/** What a reader found at a word: the filter, and the words it took. */
interface Read {
  filters: SearchFilters;
  count: number;
  /** Its last word ends inside the first word it took (`page:plan`). */
  end?: number;
  /** A word still to be typed could change it. */
  open: boolean;
  /** Typing could still change it, whatever follows (an unclosed quote). */
  held?: boolean;
}

/** A word with punctuation after it that is not part of it. */
const bare = (text: string) => text.replace(/[,.;:!?]+$/, '');

/** `"a phrase"`, `-"a phrase"`, `-word` and `in:title`. */
function readText(word: Word): Read | 'started' | undefined {
  const { quoted } = word;
  if (quoted) {
    if (!quoted.text) return 'started';
    const filters: SearchFilters = quoted.negated
      ? { excluded: [quoted.text] }
      : { phrases: [quoted.text] };
    return { filters, count: 1, open: false, held: !quoted.closed };
  }
  if (word.key === 'in:title') {
    return { filters: { titleOnly: true }, count: 1, open: false };
  }
  if (/^-\p{L}/u.test(word.key)) {
    return {
      filters: { excluded: [bare(word.key.slice(1))] },
      count: 1,
      open: false,
    };
  }
  return undefined;
}

/** `page:`, `tasks:`, `web:`, with words straight after (`page:plan`). */
function readKind(word: Word): Read | undefined {
  const colon = word.key.indexOf(':');
  const kind = colon > 0 ? KIND_WORDS[word.key.slice(0, colon)] : undefined;
  if (!kind) return undefined;
  const rest = colon + 1 < word.key.length;
  return {
    filters: { kind },
    count: 1,
    open: false,
    ...(rest ? { end: word.start + colon + 1 } : {}),
  };
}

/** `after:`, `before:` or `created:` and a day: `after:monday`, `before: 14 dec`. */
function readDay(
  words: readonly Word[],
  i: number,
  text: string,
  now: Date,
): Read | 'started' | undefined {
  const word = words[i]!;
  const edge = /^(after|before|created):/.exec(word.key)?.[1];
  if (edge !== 'after' && edge !== 'before' && edge !== 'created') {
    return undefined;
  }
  const inWord = word.key.slice(edge.length + 1);
  const keys = [
    ...(inWord ? [inWord] : []),
    ...words.slice(i + 1, i + 4).map((w) => w.key),
  ];
  const found = readSearchDay(keys, now);
  if (!found) return 'started';
  const count = found.count + (inWord ? 0 : 1);
  const last = words[i + count - 1]!;
  const first = inWord ? word.start + edge.length + 1 : words[i + 1]!.start;
  const day: FilterDay = {
    day: localDay(found.day),
    words: text.slice(first, last.end),
  };
  return { filters: { [edge]: day }, count, open: found.open };
}

/** The words that name each task status after `status:`. */
const STATUS_WORDS: Record<string, TaskStatus> = {
  todo: 'todo',
  'to-do': 'todo',
  doing: 'doing',
  progress: 'doing',
  'in-progress': 'doing',
  done: 'done',
};

/**
 * The filter `make` builds for the value `typed` names in `values`;
 * 'started' while it is only the start of one (or nothing yet), undefined
 * when it is no value at all.
 */
function named<T>(
  typed: string,
  values: Readonly<Record<string, T>>,
  make: (value: T) => SearchFilters,
): Read | 'started' | undefined {
  if (Object.hasOwn(values, typed)) {
    return { filters: make(values[typed] as T), count: 1, open: false };
  }
  const start =
    typed === '' || Object.keys(values).some((v) => v.startsWith(typed));
  return start ? 'started' : undefined;
}

const PRIORITY_WORDS: Record<string, TaskPriority> = Object.fromEntries(
  TASK_PRIORITIES.map((each) => [each, each]),
);
const IS_WORDS: Record<string, SearchIs> = Object.fromEntries(
  SEARCH_IS.map((each) => [each, each]),
);

/** `from:anna` and `from:"Anna Smith"`: a sender, as far as it is typed. */
function readFrom(word: Word): Read | 'started' | undefined {
  if (!word.key.startsWith('from:')) return undefined;
  const typed = word.raw.slice(5);
  const quoted = typed.startsWith('"');
  const closed = quoted && typed.length > 1 && typed.endsWith('"');
  const value = (quoted ? typed.slice(1, closed ? -1 : undefined) : typed)
    .replace(/[,;]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_FILTER_TEXT);
  if (!value) return 'started';
  return {
    filters: { from: value },
    count: 1,
    open: false,
    held: quoted && !closed,
  };
}

/**
 * `status:`, `priority:` and `is:` with a value (`status:doing`,
 * `is:open`), and `from:`. A value not yet typed in full is held back
 * from the words without narrowing; one that is no value at all is a
 * plain word.
 */
function readValue(word: Word): Read | 'started' | undefined {
  const from = readFrom(word);
  if (from) return from;
  const colon = word.key.indexOf(':');
  if (colon < 1) return undefined;
  const name = word.key.slice(0, colon);
  const typed = word.key.slice(colon + 1);
  if (name === 'status')
    return named(typed, STATUS_WORDS, (status) => ({ status }));
  if (name === 'priority')
    return named(typed, PRIORITY_WORDS, (priority) => ({ priority }));
  if (name === 'is') return named(typed, IS_WORDS, (flag) => ({ is: [flag] }));
  return undefined;
}

/**
 * `#` and a project's name; open while a longer name could still come:
 * `#cave g` may yet be `#Cave Game`, `#cave plan` no longer.
 */
function readProject(
  words: readonly Word[],
  i: number,
  projects: readonly FilterProject[],
): Read | undefined {
  const keys = words.map((w) => w.key.replace(/[,.]$/, ''));
  const found = projectAt(keys, i, projects);
  if (!found) return undefined;
  const typed = keys
    .slice(i, i + found.count)
    .join(' ')
    .slice(1);
  // A longer name could still come, with the next word as far as typed.
  const next = keys[i + found.count] ?? '';
  const open = projects.some((p) =>
    projectWords(p.name).join(' ').startsWith(`${typed} ${next}`),
  );
  return {
    filters: { project: { id: found.project.id, name: found.project.name } },
    count: found.count,
    open,
  };
}

/**
 * Whether typing can no longer change what `read` found, which ends at
 * `end`: a space follows, and either no word to come could make it longer
 * or the word after it (`next`) is typed in full and didn't.
 */
function isSettled(
  read: Read,
  end: number,
  next: Word | undefined,
  text: string,
): boolean {
  if (read.held === true) return false;
  if (read.end !== undefined || read.filters.kind !== undefined) return true;
  // A word typed in full after it, which would have made it longer if it
  // could; one still being typed (`#cave g`) might yet.
  const more = next !== undefined && next.end < text.length;
  // A space after it, and nothing still to come that could change it.
  const spaced = end < text.length && isSpace(text.charAt(end));
  return spaced && (more || !read.open);
}

/**
 * Reads the filters in what was typed in the search box: `"exact phrase"`,
 * `-word` and `in:title`, then, with `dated`, `page:` and the other kinds,
 * `status:`, `priority:`, `from:` and `is:`, `#Project`, and `after:`,
 * `before:` and `created:` with a day as task words take it. The
 * rest is what to search for. A filter's words are
 * read only once complete (`after:` alone is left out of the search but
 * narrows nothing). The text is untrusted: it is read only up to
 * `MAX_FILTER_TEXT` characters, one word at a time, and every step moves
 * on by at least one word.
 */
export function readSearch(
  text: string,
  { dated }: ReadFiltersOptions = {},
): ReadFilters {
  if (text.length > MAX_FILTER_TEXT) return { found: [], words: text.trim() };
  const words = wordsOf(text);
  const found: FoundFilter[] = [];
  const kept: string[] = [];
  for (let i = 0; i < words.length;) {
    const word = words[i]!;
    const read =
      readText(word) ??
      (dated &&
        (readKind(word) ??
          readValue(word) ??
          readDay(words, i, text, dated.now) ??
          readProject(words, i, dated.projects)));
    if (read === undefined) {
      kept.push(text.slice(word.start, word.end));
      i += 1;
      continue;
    }
    if (read === 'started') {
      i += 1;
      continue;
    }
    const last = words[i + read.count - 1]!;
    const end = read.end ?? last.end;
    found.push({
      filters: read.filters,
      start: word.start,
      end,
      settled: isSettled(read, end, words[i + read.count], text),
    });
    if (read.end !== undefined) kept.push(text.slice(read.end, word.end));
    i += read.count;
  }
  return { found, words: kept.join(' ') };
}

/** `filters` with those `found` laid over them, later ones winning. */
export function withFound(
  filters: SearchFilters,
  found: readonly FoundFilter[],
): SearchFilters {
  return found.reduce<SearchFilters>(
    (all, each) => mergeFilters(all, each.filters),
    filters,
  );
}

/**
 * The text without the words of the settled filters in `found`, with the
 * place `caret` moves to. Spaces left doubled where words came out are
 * taken in once, so the words around stay apart by one.
 */
export function withoutSettled(
  text: string,
  found: readonly FoundFilter[],
  caret: number,
): { text: string; caret: number } {
  let out = '';
  let at = 0;
  let moved = caret;
  for (const each of found) {
    if (!each.settled) continue;
    let end = each.end;
    while (end < text.length && /\s/.test(text.charAt(end))) end += 1;
    // The last space before the words stays, unless at the start.
    out += text.slice(at, each.start);
    if (caret >= end) moved -= end - each.start;
    else if (caret > each.start) moved -= caret - each.start;
    at = end;
  }
  out += text.slice(at);
  return { text: out, caret: Math.max(0, Math.min(moved, out.length)) };
}
