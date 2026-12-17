import {
  HOST_SEARCH_KINDS,
  type HostSearchKind,
  type SearchIs,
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

/** The kinds each `is:` flag is true of. */
const IS_KINDS: Record<SearchIs, ReadonlySet<HostSearchKind>> = {
  open: new Set(['task']),
  done: new Set(['task']),
  starred: new Set(['page', 'task', 'chat']),
  archived: new Set(['page', 'task']),
  unread: new Set(['mail']),
};

/** Kinds with no date of their own to say when they were created. */
const NOT_CREATED: ReadonlySet<HostSearchKind> = new Set(['event', 'web']);

/**
 * Whether `kind` has what the new filters of `query` look at: `status:`
 * and `priority:` are a task's, `from:` a mail's, `is:` one of its flags'
 * kinds, `created:` any kind with a creation date. A kind without it can
 * never match, so it is left out.
 */
export function canMatch(kind: HostSearchKind, query: SearchQuery): boolean {
  if ((query.status || query.priority) && kind !== 'task') return false;
  if (query.from && kind !== 'mail') return false;
  if (query.created && NOT_CREATED.has(kind)) return false;
  return (query.is ?? []).every((flag) => IS_KINDS[flag].has(kind));
}

/** Whether `query` reads more than plain words. */
const hasTextFilters = ({ phrases, excluded, titleOnly }: SearchQuery) =>
  phrases.length > 0 || excluded.length > 0 || titleOnly;

/**
 * The kinds `search.run` searches for `query`, of those `asked` for, with
 * how many hits of each to answer with, in the order of `HOST_SEARCH_KINDS`:
 * the query's kind alone when it names one, none that belong to no project
 * when it keeps to one, no sites beside a phrase, `-word` or `in:title`,
 * and none that lack what `status:`, `priority:`, `from:`, `is:` or
 * `created:` look at (`canMatch`).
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
    if (!canMatch(kind, query)) return [];
    return [[kind, limit]];
  });
}
