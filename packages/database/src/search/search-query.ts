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
 * - `after:` and `before:` with a day (`friday`, `last week`, `14 dec`).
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
    query.project ? `#${query.project.name}` : '',
    query.after ? `after:${query.after.words}` : '',
    query.before ? `before:${query.before.words}` : '',
  ];
  return parts.filter(Boolean).join(' ');
}
