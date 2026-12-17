import type { EventSearchHit, MeaningResult } from '@ariadne/contracts';
import { latestAnswer, type Asked } from './latest-answer.ts';
import { didAction } from './tips/actions.ts';
import {
  commandQuery,
  wantsMeaning,
  withMeaningHits,
  type PaletteHit,
} from './palette-hits.ts';
import { renderResults } from './palette-rows.ts';
import type { FilterBar, FilteredQuery } from './search-filters/filter-bar.ts';
import type { SearchFilters } from '@ariadne/database';
import { hasFilters } from './search-filters/filter-words.ts';
import type { Hint, HintBar } from './search-window/hint-bar.ts';
import type { KindTabs } from './search-window/kind-tabs.ts';
import {
  kindOfTab,
  nextTab,
  tabCounts,
  tabOfKind,
  type HitTotals,
  type KindTab,
} from './search-window/kinds.ts';
import {
  arrangeResults,
  groupStart,
  type ShowAll,
} from './search-window/result-groups.ts';

/**
 * How long a typed key waits before words are searched: long enough to
 * take a few quick keys at once, short of the 100 ms budget (#706).
 */
const WORDS_AFTER_MS = 25;

/** How much longer search by meaning and inside files wait. */
const SLOW_SOURCES_AFTER_MS = 60;

/** What the palette says under the results while Related ones may be missing. */
function meaningNote(state: MeaningResult['state']): string {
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
function emptyText({ words, filters }: FilteredQuery): string {
  if (commandQuery(words) !== undefined) return 'No commands match';
  return words.trim() || hasFilters(filters)
    ? 'Nothing found'
    : 'Type to search pages, tasks and more';
}

/** A query of words alone, with no filters. */
const wordsOnly = (words: string): FilteredQuery => ({
  words,
  filters: {},
});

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
type ChooseAction = 'open' | 'join' | 'second';

/** Rows past the last that load the next page of one kind. */
const MORE_AHEAD = 5;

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

/** A row's identity across arrangements: kind and id. */
const sameHit = (a: PaletteHit | undefined) => (b: PaletteHit) =>
  a?.kind === b.kind && a.id === b.id;

/** The Ctrl+K palette: finds pages and tasks, and runs commands. */
export function createPalette(options: PaletteOptions): {
  /** Opens empty, or narrowed by `filters` (`mail:` for `/` in Mail). */
  show(filters?: SearchFilters, words?: string): void;
  hide(): void;
  /** The control that opened the palette, while it has the keys. */
  origin(): HTMLElement | null;
  refreshEvents(): void;
  /** Keeps the search to the kind of `tab`, as pressing it does. */
  pickTab(tab: KindTab): void;
} {
  const { root, input, list } = options;
  /** What the sources found for the query on screen, in their order. */
  let found: PaletteHit[] = [];
  /** How many of each kind there are; none before the first answer. */
  let totals: HitTotals | undefined;
  /** The rows shown: `found` grouped by kind, with headings. */
  let hits: PaletteHit[] = [];
  let showAll: ReadonlyMap<string, ShowAll> = new Map();
  let active = 0;
  /** Each keystroke asks anew; closing drops every search on its way. */
  const searches = latestAnswer();
  /** Refreshing only the event rows asks apart from the main search. */
  const eventAnswers = latestAnswer();
  /** The next rows of one kind, asked as the keys or the list near the end. */
  const morePages = latestAnswer();
  let paging = false;
  /** The kind the search keeps to has no more rows past those listed. */
  let exhausted = false;
  /** The query the rows on screen answer, once its search has arrived. */
  let displayed: FilteredQuery | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let returnFocus: HTMLElement | null = null;
  /** Said under the results, such as that Related ones are still coming. */
  let note = '';
  /** Said about the last key (no call to join); lasts until the next change. */
  let notice = '';
  /** What the box asks for now, read when it changes. */
  let asked: FilteredQuery = wordsOnly('');
  /** Reads the box, moving filters typed in full into chips. */
  const read = () => options.filters?.read() ?? wordsOnly(input.value);
  const mod = options.mac ? '⌘' : 'Ctrl';
  const tab = () => tabOfKind(asked.filters.kind);
  const commandsOnly = () => commandQuery(asked.words) !== undefined;

  /**
   * Groups `found` into the rows shown. Once the user has moved the keys
   * they stay on the same row; until then they stay on the first.
   */
  const arrange = () => {
    const keep = active > 0 ? hits[active] : undefined;
    const next = commandsOnly()
      ? { hits: found, showAll: new Map<string, ShowAll>() }
      : arrangeResults(found, {
          tab: tab(),
          totals: totals ?? {},
          words: asked.words,
          sorted: asked.sort !== undefined,
        });
    hits = next.hits;
    showAll = next.showAll;
    active = Math.max(0, hits.findIndex(sameHit(keep)));
  };

  /** The keys that work now, each a button in the hint bar. */
  const hints = (): Hint[] => {
    const shown: Hint[] = [];
    if (hits.length > 0) {
      shown.push(
        { keys: '↑↓', label: 'Move', run: () => move(1) },
        { keys: '↵', label: 'Open', run: () => chooseActive('open') },
      );
      const row = hits[active];
      const second = row && options.second?.(row);
      if (second)
        shown.push({
          keys: `${mod} ↵`,
          label: second.label,
          run: () => chooseActive('second'),
        });
    }
    if (groupStart(hits, active, 1) !== active)
      shown.push({ keys: `${mod} ↑↓`, label: 'Groups', run: () => jump(1) });
    if (!commandsOnly())
      shown.push({
        keys: 'Tab',
        label: 'Next kind',
        run: () => pickTab(nextTab(tab(), 1)),
      });
    shown.push(...(options.tools?.hints() ?? []));
    shown.push({ keys: 'Esc', label: 'Close', run: () => hide() });
    return shown;
  };

  /** The tabs and hints, which follow the box at once, before any answer. */
  const renderChrome = () => {
    const typed = asked.words.trim() !== '' || hasFilters(asked.filters);
    options.tabs?.render({
      active: tab(),
      counts: typed && totals ? tabCounts(totals) : undefined,
      hidden: commandsOnly(),
    });
    options.hints?.render(hints());
  };

  const render = () => {
    renderResults(
      options,
      { hits, active, note: notice || note, showAll, pickTab },
      () => options.emptyText?.(asked) ?? emptyText(asked),
      choose,
    );
    renderChrome();
    options.tools?.highlight?.(hits[active], asked);
  };

  /** The search for the current text, once it has been started. */
  let running: Promise<boolean> | undefined;

  /** Runs the search for the current text. Resolves false if it was superseded. */
  const runSearch = (query: FilteredQuery, mine: Asked): Promise<boolean> =>
    options.search(query).then(
      (answer) => {
        // A newer query was typed, or the palette closed, while this one ran.
        if (mine.stale()) return false;
        found = answer.hits;
        totals = answer.totals;
        note = answer.note ?? '';
        displayed = query;
        active = 0;
        arrange();
        render();
        // The slower sources wait for a pause in typing, not every key.
        setTimeout(() => {
          if (mine.stale()) return;
          addFiles(query, mine);
          addRelated(query, mine);
        }, SLOW_SOURCES_AFTER_MS);
        return true;
      },
      (error: unknown) => {
        if (!mine.stale()) options.onError(error);
        return false;
      },
    );

  /**
   * Adds matches by meaning to their kinds' groups once they arrive. Word
   * matches never wait for them, and Enter does not either.
   */
  const addRelated = (query: FilteredQuery, mine: Asked) => {
    if (!wantsMeaning(query.words)) return;
    options.related?.(query)?.then(
      (result) => {
        if (mine.stale() || root.hidden) return;
        found = withMeaningHits(found, result.hits, options.most?.(query));
        note = meaningNote(result.state);
        // The keys stay on the row they were on.
        arrange();
        render();
      },
      // Word matches are already shown; related ones are a bonus.
      () => {},
    );
  };

  /** Adds lines found inside files once they arrive; nothing waits for them. */
  const addFiles = (query: FilteredQuery, mine: Asked) => {
    options.files?.(query)?.then(
      (files) => {
        if (mine.stale() || root.hidden || files.length === 0) return;
        found = [...found, ...files];
        arrange();
        render();
      },
      // The other results are already shown; file lines are a bonus.
      () => {},
    );
  };

  /** Asks for the next rows of the kind the search keeps to, once at a time. */
  const loadMore = () => {
    const query = displayed;
    if (paging || exhausted || !query || query !== asked || !totals) return;
    const next = options.more?.(query, found, totals);
    if (!next) return;
    paging = true;
    const mine = morePages.ask();
    next.then(
      (rows) => {
        if (mine.stale()) return;
        paging = false;
        if (root.hidden || displayed !== query) return;
        const fresh = rows.filter((row) => !found.some(sameHit(row)));
        if (fresh.length === 0) {
          exhausted = true;
          return;
        }
        found = [...found, ...fresh];
        arrange();
        render();
      },
      (error: unknown) => {
        if (mine.stale()) return;
        paging = false;
        options.onError(error);
      },
    );
  };

  const update = () => {
    clearTimeout(timer);
    running = undefined;
    displayed = undefined;
    notice = '';
    eventAnswers.drop();
    morePages.drop();
    paging = false;
    exhausted = false;
    const query = read();
    asked = query;
    const mine = searches.ask();
    if (!query.words.trim() && !hasFilters(query.filters)) {
      // The timer is cleared above: Enter must not wait for a search that
      // will never run, and opens the row shown.
      timer = undefined;
      note = '';
      totals = undefined;
      found = [];
      showAll = new Map();
      hits = options.start();
      active = 0;
      render();
      return;
    }
    renderChrome();
    timer = setTimeout(() => {
      timer = undefined;
      running = runSearch(query, mine);
    }, WORDS_AFTER_MS);
  };

  /** Keeps the search to `next`'s kind (a tab, Tab, Show all) and asks again. */
  function pickTab(next: KindTab): boolean {
    if (!options.filters || commandsOnly()) return false;
    const kind = kindOfTab(next);
    options.filters.narrow('kind', kind ? { kind } : {});
    update();
    return true;
  }

  /** Opens the active hit, waiting for results of what was just typed. */
  const chooseActive = (action: ChooseAction) => {
    const mine = searches.last();
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      running = runSearch(asked, mine);
    }
    if (!running) {
      choose(active, action);
      return;
    }
    void running.then((fresh) => {
      if (fresh && !mine.stale() && !root.hidden) choose(active, action);
    });
  };

  /** Says `words` about the last key under the results, keeping them. */
  const say = (words: string) => {
    notice = words;
    render();
  };

  const choose = (index: number, action: ChooseAction = 'open') => {
    const hit = hits[index];
    if (!hit) return;
    if (action === 'join') {
      if (!hit.event?.callUrl) return say('This event has no call link.');
      hide();
      options.join?.(hit.event);
      return;
    }
    if (action === 'second') {
      const second = options.second?.(hit);
      if (!second)
        return say(
          `${mod}+Enter opens a page in a new window or joins an event's call.`,
        );
      hide();
      second.run();
      return;
    }
    // A command that opens nothing (a theme) leaves focus where it was.
    hide(hit.kind === 'command');
    options.open(hit);
  };

  /** Moves the keys `step` rows, round the ends, asking for more near the end. */
  function move(step: 1 | -1): void {
    if (hits.length === 0) return;
    active = (active + step + hits.length) % hits.length;
    notice = '';
    render();
    if (active >= hits.length - MORE_AHEAD) loadMore();
  }

  /** Moves the keys to the next or previous group (Ctrl+↑ ↓). */
  function jump(step: 1 | -1): void {
    const next = groupStart(hits, active, step);
    if (next === active) return;
    active = next;
    notice = '';
    render();
  }

  function show(filters?: SearchFilters, words = ''): void {
    if (!root.hidden) {
      input.select();
      return;
    }
    returnFocus = document.activeElement as HTMLElement | null;
    root.hidden = false;
    input.value = words;
    options.filters?.reset(filters);
    update();
    input.focus();
  }

  function hide(restoreFocus = true): void {
    if (root.hidden) return;
    clearTimeout(timer);
    timer = undefined;
    running = undefined;
    notice = '';
    searches.drop();
    eventAnswers.drop();
    morePages.drop();
    paging = false;
    options.tools?.close();
    // It fades out (styles/motion.css): its field must not keep the keys.
    if (root.contains(document.activeElement)) input.blur();
    root.hidden = true;
    if (restoreFocus) returnFocus?.focus();
    returnFocus = null;
  }

  input.addEventListener('input', update);
  /** Tab and Shift+Tab move between kinds; the box never lets the keys out. */
  const tabKey = (event: KeyboardEvent) => {
    event.preventDefault();
    if (event.altKey) return;
    if (pickTab(nextTab(tab(), event.shiftKey ? -1 : 1)))
      didAction('search-kind-key');
  };

  /** The keys the box takes for the results; false for those it leaves. */
  const resultKey = (event: KeyboardEvent): boolean => {
    const modKey = options.mac ? event.metaKey : event.ctrlKey;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        if (modKey) jump(step);
        else move(step);
        return true;
      }
      case 'Enter':
        chooseActive(event.altKey ? 'join' : modKey ? 'second' : 'open');
        return true;
      case 'Escape':
        hide();
        return true;
      default:
        return false;
    }
  };

  input.addEventListener('keydown', (event) => {
    if (options.filters?.key(event)) {
      event.preventDefault();
      update();
    } else if (options.tools?.key(event)) {
      event.preventDefault();
    } else if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey) {
      tabKey(event);
    } else if (resultKey(event)) {
      event.preventDefault();
    }
  });
  // The list near its end asks for the kind's next rows.
  list.addEventListener('scroll', () => {
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 80)
      loadMore();
  });
  // Clicking outside the panel closes it.
  root.addEventListener('mousedown', (event) => {
    if (event.target === root) hide();
  });
  input.addEventListener('blur', () => {
    setTimeout(() => {
      if (!root.contains(document.activeElement)) hide(false);
    });
  });

  /**
   * Re-asks only for calendar events (a calendar was added, synced or
   * removed). The other rows, the active one and the typing stay as they
   * are; a first search still on its way is simply asked again.
   */
  function refreshEvents(): void {
    const { kind, project } = asked.filters;
    if (
      root.hidden ||
      !options.events ||
      project ||
      (kind && kind !== 'event') ||
      commandsOnly()
    )
      return;
    if (displayed !== asked) {
      if (running) running = runSearch(asked, searches.ask());
      return;
    }
    const query = asked;
    const mine = eventAnswers.ask();
    options.events(query).then(
      (events) => {
        if (mine.stale() || root.hidden || displayed !== query) return;
        found = [...found.filter((hit) => hit.kind !== 'event'), ...events];
        arrange();
        render();
      },
      // The rows on screen are still right enough; say nothing.
      () => {},
    );
  }

  return { show, hide, refreshEvents, pickTab, origin: () => returnFocus };
}
