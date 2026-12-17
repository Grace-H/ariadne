import type { MeaningResult } from '@ariadne/contracts';
import { commandQuery } from './palette-hits.ts';
import type { FilteredQuery } from './search-filters/filter-bar.ts';
import { hasFilters } from './search-filters/filter-words.ts';

/** What the palette says under the results while Related ones may be missing. */
export function meaningNote(state: MeaningResult['state']): string {
  switch (state) {
    case 'preparing':
      return 'Related results appear once the search model is ready.';
    case 'indexing':
      return 'Some pages are still being indexed for related results.';
    case 'failed':
      return 'Related results are unavailable right now.';
    default:
      return '';
  }
}

/** What the palette says when nothing matches `query`. */
export function emptyText({ words, filters }: FilteredQuery): string {
  if (commandQuery(words) !== undefined) return 'No commands match';
  return words.trim() || hasFilters(filters)
    ? 'Nothing found'
    : 'Type to search pages, tasks and more';
}

/** A query of words alone, with no filters. */
export const wordsOnly = (words: string): FilteredQuery => ({
  words,
  filters: {},
});
