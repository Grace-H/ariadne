import {
  MAX_SEARCH_TEXT,
  type SearchQuery,
  type SearchSort,
} from '@ariadne/contracts';
import {
  readSearch,
  withFound,
  type FilterProject,
  type SearchFilters,
} from './read-search.ts';

/**
 * The grammar of search words, one for the search window, smart sections
 * and the host (so agents too):
 *
 * - `lantern festival` plain words: each a word or the start of one;
 * - `"lantern festival"` a phrase: the words together, in order;
 * - `-boss` (or `-"big boss"`) leaves out what holds it;
 * - `in:title` looks in titles only;
 * - `page:`, `task:`, `mail:`, `event:`, `chat:`, `run:`, `file:`, `tab:`,
 *   `web:` keep to a kind; `#Project` to a project;
 * - `status:` and `priority:` of tasks, `from:` a mail sender and `is:`
 *   (`open`, `done`, `starred`, `archived`, `unread`);
 * - `after:` and `before:` (when it changed) and `created:` with a day
 *   (`friday`, `last week`, `14 dec`).
 *
 * The text is untrusted: it is read up to `MAX_SEARCH_TEXT` characters,
 * word by word, and every step moves on.
 */

export interface ParseSearchOptions {
  projects: readonly FilterProject[];
  now: Date;
}

/**
 * A `SearchQuery` from the words and filters read out of a text, or held
 * by the search window's chips.
 */
export function searchQueryOf(
  filters: SearchFilters,
  words: string,
  sort?: SearchSort,
): SearchQuery {
  return {
    words: words.replace(/\s+/g, ' ').trim(),
    phrases: filters.phrases ?? [],
    excluded: filters.excluded ?? [],
    titleOnly: filters.titleOnly === true,
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.project ? { project: filters.project } : {}),
    ...(filters.after ? { after: filters.after } : {}),
    ...(filters.before ? { before: filters.before } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.priority ? { priority: filters.priority } : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.created ? { created: filters.created } : {}),
    ...(filters.is?.length ? { is: filters.is } : {}),
    ...(sort ? { sort } : {}),
  };
}

/**
 * Reads a whole text as a search: every word of it counts, finished or
 * not, as it does in a saved search or an agent's call.
 */
export function parseSearch(
  text: string,
  options: ParseSearchOptions,
): SearchQuery {
  const read = readSearch(text.slice(0, MAX_SEARCH_TEXT), { dated: options });
  return searchQueryOf(withFound({}, read.found), read.words);
}

/** The words, phrases, excluded words and `in:title` of a text, and no more. */
export type SearchWords = Pick<
  SearchQuery,
  'words' | 'phrases' | 'excluded' | 'titleOnly'
>;

/**
 * Reads only what a source can look for: what the host and an agent's call
 * get, with the project and days as parameters of their own.
 */
export function parseSearchWords(text: string): SearchWords {
  const read = readSearch(text.slice(0, MAX_SEARCH_TEXT));
  const { words, phrases, excluded, titleOnly } = searchQueryOf(
    withFound({}, read.found),
    read.words,
  );
  return { words, phrases, excluded, titleOnly };
}

/** A phrase or excluded word as written: no quote of its own to break out. */
const plain = (text: string) => text.replaceAll('"', ' ').trim();

/** A sender as typed after `from:`: in quotes when it has spaces. */
const fromText = (from: string) =>
  /\s/.test(plain(from)) ? `"${plain(from)}"` : plain(from);

/**
 * Writes a search as the words it was read from, so reading them again
 * gives it back (`parseSearch(searchText(query))`). Words come first, so
 * a day filter never takes the words after it.
 */
export function searchText(query: Partial<SearchQuery>): string {
  const parts = [
    query.words?.trim() ?? '',
    ...(query.phrases ?? []).map((phrase) => `"${plain(phrase)}"`),
    ...(query.excluded ?? []).map((word) =>
      /\s/.test(plain(word)) ? `-"${plain(word)}"` : `-${plain(word)}`,
    ),
    query.titleOnly ? 'in:title' : '',
    query.kind ? `${query.kind}:` : '',
    query.status ? `status:${query.status}` : '',
    query.priority ? `priority:${query.priority}` : '',
    query.from ? `from:${fromText(query.from)}` : '',
    ...(query.is ?? []).map((flag) => `is:${flag}`),
    query.project ? `#${query.project.name}` : '',
    query.after ? `after:${query.after.words}` : '',
    query.before ? `before:${query.before.words}` : '',
    query.created ? `created:${query.created.words}` : '',
  ];
  return parts.filter(Boolean).join(' ');
}
