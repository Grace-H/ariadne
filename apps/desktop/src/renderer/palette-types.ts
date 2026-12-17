import type { EventSearchHit, MeaningResult } from '@ariadne/contracts';
import type { PaletteHit } from './palette-hits.ts';
import type { FilterBar, FilteredQuery } from './search-filters/filter-bar.ts';
import type { Hint, HintBar } from './search-window/hint-bar.ts';
import type { KindTabs } from './search-window/kind-tabs.ts';
import type { HitTotals } from './search-window/kinds.ts';

/** What a search found: its rows, and how many of each kind there are in all. */
export interface SearchAnswer {
  hits: PaletteHit[];
  totals: HitTotals;
  /** A line under the rows, such as which kinds a filter left out. */
  note?: string;
}

/** A row's second action (Ctrl+Enter): open in a new window, join a call. */
export interface SecondAction {
  label: string;
  run(): void;
}

/** How a row is chosen: opened, its call joined, or its second action. */
export type ChooseAction = 'open' | 'join' | 'second';

export interface PaletteOptions {
  root: HTMLElement;
  input: HTMLInputElement;
  list: HTMLUListElement;
  search(query: FilteredQuery): Promise<SearchAnswer>;
  /**
   * The next rows of the one kind a search keeps to, after those `found`
   * (Show all pages through up to 500); undefined when there are no more.
   */
  more?(
    query: FilteredQuery,
    found: readonly PaletteHit[],
    totals: HitTotals,
  ): Promise<PaletteHit[]> | undefined;
  /**
   * Matches by meaning, added below once they arrive; undefined when the
   * filters leave nothing they could find.
   */
  related?(query: FilteredQuery): Promise<MeaningResult> | undefined;
  /**
   * Lines inside files, added once they arrive; undefined when there is
   * nowhere to look.
   */
  files?(query: FilteredQuery): Promise<PaletteHit[]> | undefined;
  /** The chips that narrow the search, under the box. */
  filters?: FilterBar;
  /** The kind tabs under the box, and the hint bar at the foot. */
  tabs?: KindTabs;
  hints?: HintBar;
  /**
   * What the window adds around the box: keys it takes (Ctrl+F opens the
   * Filter menu), hints for them, and closing what it opened.
   */
  tools?: {
    key(event: KeyboardEvent): boolean;
    hints(): Hint[];
    /** The row now highlighted, or none, for the preview beside the rows. */
    highlight?(hit: PaletteHit | undefined, query: FilteredQuery): void;
    /** Shows the actions of a row (the ⋯ button, right-click). */
    openActions?(hit: PaletteHit): void;
    /** The hints that replace all others while the actions show. */
    menuHints?(): Hint[] | undefined;
    close(): void;
  };
  /** What to say when nothing matches a narrowed search. */
  emptyText?(query: FilteredQuery): string | undefined;
  /** Most rows a query lists, words and meaning together. */
  most?(query: FilteredQuery): number;
  /** What it lists before anything is typed: recent items and suggestions. */
  start(): PaletteHit[];
  /** A page's icon, shown before its title; empty for none. */
  pageIcon(id: string): string;
  open(hit: PaletteHit): void;
  join?(event: EventSearchHit): void;
  /** A row's second action, if it has one. */
  second?(hit: PaletteHit): SecondAction | undefined;
  /** Calendar events alone for a query, to refresh just those rows. */
  events?(query: FilteredQuery): Promise<PaletteHit[]>;
  /** Writes keys as the platform does: Cmd on a Mac. */
  mac?: boolean;
  onError(error: unknown): void;
}
