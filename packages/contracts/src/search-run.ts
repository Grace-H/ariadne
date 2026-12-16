import { z } from 'zod';
import { SiteSuggestion } from './browser-history.ts';
import { EventSearchHit } from './calendars.ts';
import { ConversationSearchHit } from './conversations.ts';
import { MailSearchHit } from './mail.ts';
import { PageSearchHit } from './pages.ts';
import { RunSearchHit } from './run-filters.ts';
import { TaskSearchHit } from './search.ts';
import { SearchQuery } from './search-query.ts';
import { MAX_NARROWED_HITS } from './search-scope.ts';

/**
 * One search over every kind the host keeps (#1694): the search window
 * asks it once per keystroke, and agents through the `search` tool.
 */

/**
 * The kinds the host searches by words. Lines in linked files and search
 * by meaning wait a moment and are asked apart; open tabs are the
 * window's own.
 */
export const HOST_SEARCH_KINDS = [
  'page',
  'task',
  'chat',
  'run',
  'mail',
  'event',
  'web',
] as const;
export const HostSearchKind = z.enum(HOST_SEARCH_KINDS);
export type HostSearchKind = z.infer<typeof HostSearchKind>;

/**
 * Most hits of one kind a search counts and can page through, as in
 * Linear: a total at the cap reads as "500 or more".
 */
export const MAX_SEARCH_TOTAL = 500;

/** How many hits of a kind one answer holds when not told. */
export const SEARCH_RUN_HITS = 5;

/** The hits of one kind, a page of them, and how many there are in all. */
const KindAnswer = <T extends z.ZodType>(hit: T) =>
  z.object({
    hits: z.array(hit),
    /** Every hit of the kind, counted up to `MAX_SEARCH_TOTAL`. */
    total: z.number().int().min(0).max(MAX_SEARCH_TOTAL),
  });

export const SearchRunResult = z.object({
  page: KindAnswer(PageSearchHit).optional(),
  task: KindAnswer(TaskSearchHit).optional(),
  chat: KindAnswer(ConversationSearchHit).optional(),
  run: KindAnswer(RunSearchHit).optional(),
  mail: KindAnswer(MailSearchHit).optional(),
  event: KindAnswer(EventSearchHit).optional(),
  web: KindAnswer(SiteSuggestion).optional(),
  /**
   * The kinds that could not be searched, and why: one failing source
   * leaves the others' answers in place.
   */
  failed: z.array(z.object({ kind: HostSearchKind, message: z.string() })),
});
export type SearchRunResult = z.infer<typeof SearchRunResult>;

/** How many hits of each kind to answer with; a kind left out is not searched. */
export const SearchRunKinds = z.partialRecord(
  HostSearchKind,
  z.number().int().min(1).max(MAX_NARROWED_HITS),
);
export type SearchRunKinds = z.infer<typeof SearchRunKinds>;

export const SearchRunMethods = {
  /**
   * Applies `query` to every kind in `kinds` in one call and answers per
   * kind with up to its number of hits, from `offset` on, and its total.
   * The query's kind keeps to that kind alone; its project leaves out the
   * kinds that belong to no project (mail, events, sites); a phrase,
   * `-word` or `in:title` leaves out sites, which match plain words only.
   * Without `kinds`, `SEARCH_RUN_HITS` of every kind.
   */
  'search.run': {
    params: z.object({
      query: SearchQuery,
      kinds: SearchRunKinds.optional(),
      offset: z
        .number()
        .int()
        .min(0)
        .max(MAX_SEARCH_TOTAL - 1)
        .default(0),
    }),
    result: SearchRunResult,
  },
} as const;
