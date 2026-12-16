/**
 * Opens the search palette on a search made elsewhere (a sidebar smart
 * section's See all): the window's parts ask, the palette answers. A DOM
 * event keeps the sidebar from needing the palette.
 */
import type { SearchFilters } from './search-filters/read-search-filters.ts';

const REQUEST = 'search-request';

interface Request {
  filters: SearchFilters;
  words: string;
}

/** Asks the palette to open with `filters` chosen and `words` typed. */
export function requestSearch(filters: SearchFilters, words: string): void {
  document.dispatchEvent(
    new CustomEvent<Request>(REQUEST, { detail: { filters, words } }),
  );
}

/** Calls `open` whenever a search is requested. */
export function onSearchRequest(
  open: (filters: SearchFilters, words: string) => void,
): void {
  document.addEventListener(REQUEST, (event) => {
    const { filters, words } = (event as CustomEvent<Request>).detail;
    open(filters, words);
  });
}
