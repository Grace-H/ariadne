import {
  daySpan,
  HOST_SEARCH_KINDS,
  MAX_SEARCH_TOTAL,
  SEARCH_RUN_HITS,
  type RpcParams,
  type SearchQuery,
  type SearchRunKinds,
  type SearchRunResult,
} from '@ariadne/contracts';
import { searchedKinds, searchText } from '@ariadne/database';
import { narrowedHits, type SearchFacts } from './facts.ts';
import { sortedHits, type SortDates } from './sort.ts';
import type { KindHit, SearchSources, SourceQuery } from './sources.ts';

/** Every kind, `SEARCH_RUN_HITS` each: what a call without `kinds` asks for. */
const EVERY_KIND: SearchRunKinds = Object.fromEntries(
  HOST_SEARCH_KINDS.map((kind) => [kind, SEARCH_RUN_HITS]),
);

/** What every source reads of `query`: its words in the grammar, project and days. */
export function sourceQuery(query: SearchQuery): SourceQuery {
  return {
    text: searchText({
      words: query.words,
      phrases: query.phrases,
      excluded: query.excluded,
      titleOnly: query.titleOnly,
    }),
    ...(query.project ? { projectId: query.project.id } : {}),
    ...daySpan({ after: query.after?.day, before: query.before?.day }),
  };
}

/** Why a source failed, in words a person can read. */
const reason = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Applies `query` to every kind asked for, in one call (#1694): each
 * source finds up to `MAX_SEARCH_TOTAL` hits, which gives the kind's
 * total, and the answer keeps the page from `offset`. Sources run side by
 * side; one that fails is named in `failed` and the others still answer.
 * With `query.sort` each kind's hits are put in that order before the
 * page is cut, so the first page holds the newest, say, of all 500.
 * `status:`, `priority:`, `from:`, `is:` and `created:` keep the hits of
 * each kind that hold them (`narrowedHits`), after the sources answered:
 * they look at each kind's best `MAX_SEARCH_TOTAL` word matches, so a
 * total counts within those.
 */
export async function runSearch(
  sources: SearchSources,
  { query, kinds = EVERY_KIND, offset = 0 }: RpcParams<'search.run'>,
  dates: SortDates = {},
  facts: SearchFacts = {},
): Promise<SearchRunResult> {
  const asked = sourceQuery(query);
  const searched = searchedKinds(query, kinds).filter(
    ([kind]) => sources[kind] !== undefined,
  );
  const answers = await Promise.allSettled(
    searched.map(async ([kind, limit]) => {
      const source = sources[kind];
      return (
        (await source?.(asked, MAX_SEARCH_TOTAL, {
          from: offset,
          to: offset + limit,
        })) ?? []
      );
    }),
  );
  const result: SearchRunResult = { failed: [] };
  searched.forEach(([kind, limit], index) => {
    const answer = answers[index];
    if (answer?.status === 'rejected') {
      result.failed.push({ kind, message: reason(answer.reason) });
      return;
    }
    const found = sortedHits(
      kind,
      narrowedHits(
        kind,
        (answer?.value ?? []) as KindHit<typeof kind>[],
        query,
        facts,
      ),
      query.sort,
      dates,
    );
    Object.assign(result, {
      [kind]: {
        hits: found.slice(offset, offset + limit),
        total: Math.min(found.length, MAX_SEARCH_TOTAL),
      },
    });
  });
  return result;
}
