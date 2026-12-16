import {
  HOST_SEARCH_KINDS,
  type HostSearchKind,
  type SearchQuery,
  type SearchRunKinds,
} from '@ariadne/contracts';

/** Kinds that belong to no project: a search kept to one leaves them out. */
const WITHOUT_PROJECT: ReadonlySet<HostSearchKind> = new Set([
  'mail',
  'event',
  'web',
]);

/** Kinds matched by plain words only: a phrase, `-word` or `in:title` leaves them out. */
const WORDS_ONLY: ReadonlySet<HostSearchKind> = new Set(['web']);

/** Whether `query` reads more than plain words. */
const hasTextFilters = ({ phrases, excluded, titleOnly }: SearchQuery) =>
  phrases.length > 0 || excluded.length > 0 || titleOnly;

/**
 * The kinds `search.run` searches for `query`, of those `asked` for, with
 * how many hits of each to answer with, in the order of `HOST_SEARCH_KINDS`:
 * the query's kind alone when it names one, none that belong to no project
 * when it keeps to one, and no sites beside a phrase, `-word` or `in:title`.
 */
export function searchedKinds(
  query: SearchQuery,
  asked: SearchRunKinds,
): [HostSearchKind, number][] {
  const textFilters = hasTextFilters(query);
  return HOST_SEARCH_KINDS.flatMap((kind): [HostSearchKind, number][] => {
    const limit = asked[kind];
    if (limit === undefined) return [];
    if (query.kind !== undefined && query.kind !== kind) return [];
    if (query.project && WITHOUT_PROJECT.has(kind)) return [];
    if (textFilters && WORDS_ONLY.has(kind)) return [];
    return [[kind, limit]];
  });
}
