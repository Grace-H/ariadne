import { z } from 'zod';
import { SearchKind } from './search-scope.ts';
import { TaskPriority, TaskStatus } from './tasks.ts';

/**
 * What a search says, read from the words typed in the search box, a smart
 * section or an agent's call. `parseSearch` in `@ariadne/database` reads
 * text into one and `searchText` writes one back, so chips, menus, saved
 * searches and agents all speak the same words.
 */

/** Most characters of search text the grammar reads; the box takes as many. */
export const MAX_SEARCH_TEXT = 500;

/** Most phrases, and most excluded words, one search keeps. */
export const MAX_QUERY_TERMS = 20;

/** A day a search starts or ends at, and the words that named it. */
export const SearchDay = z.object({
  /** The local day, `YYYY-MM-DD`. */
  day: z.iso.date(),
  /** As typed after `after:` or `before:`, such as `last week`. */
  words: z.string().max(MAX_SEARCH_TEXT),
});
export type SearchDay = z.infer<typeof SearchDay>;

/** The project `#Name` keeps a search to. */
export const SearchProject = z.object({
  id: z.string().min(1),
  name: z.string().max(MAX_SEARCH_TEXT),
});
export type SearchProject = z.infer<typeof SearchProject>;

/**
 * How a search orders each kind's hits: best match first when left out,
 * `changed` (most recently changed first), `newest` or `oldest` by when it
 * was created. Not part of the typed words: the window's Sort menu sets it.
 */
export const SEARCH_SORTS = ['changed', 'newest', 'oldest'] as const;
export const SearchSort = z.enum(SEARCH_SORTS);
export type SearchSort = z.infer<typeof SearchSort>;

/**
 * What `is:` says of an item: `open` and `done` of tasks, `starred` of
 * pages, tasks and chats, `archived` of pages and tasks, `unread` of mail.
 */
export const SEARCH_IS = [
  'open',
  'done',
  'starred',
  'archived',
  'unread',
] as const;
export const SearchIs = z.enum(SEARCH_IS);
export type SearchIs = z.infer<typeof SearchIs>;

export const SearchQuery = z.object({
  /** The plain words to look for. */
  words: z.string().max(MAX_SEARCH_TEXT),
  /** `"exact phrase"`: the words together, in order. */
  phrases: z.array(z.string().max(MAX_SEARCH_TEXT)).max(MAX_QUERY_TERMS),
  /** `-word`: what a hit must not hold. */
  excluded: z.array(z.string().max(MAX_SEARCH_TEXT)).max(MAX_QUERY_TERMS),
  /** `in:title`: the words and phrases must be in the title. */
  titleOnly: z.boolean(),
  /** `page:`, `task:` and the other kinds. */
  kind: SearchKind.optional(),
  /** `#Project`. */
  project: SearchProject.optional(),
  /** `after:` a day: what changed on it or later. */
  after: SearchDay.optional(),
  /** `before:` a day: what changed before it. */
  before: SearchDay.optional(),
  /** `status:` a task's stage (todo, doing, done). */
  status: TaskStatus.optional(),
  /** `priority:` a task's priority. */
  priority: TaskPriority.optional(),
  /** `from:` a mail sender's name or address, as a part of it. */
  from: z.string().max(MAX_SEARCH_TEXT).optional(),
  /** `created:` a day: what was made on it or later. */
  created: SearchDay.optional(),
  /** `is:open`, `is:starred` and the rest; every one must hold. */
  is: z.array(SearchIs).max(SEARCH_IS.length).optional(),
  /** The order of each kind's hits; best match when left out. */
  sort: SearchSort.optional(),
});
export type SearchQuery = z.infer<typeof SearchQuery>;
