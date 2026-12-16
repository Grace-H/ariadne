import type { Page, PagePeek } from '@ariadne/contracts';
import { latestAnswer } from '../../latest-answer.ts';
import { runActivityOf } from '../../run-activity/feed.ts';
import { runsOnPage, workingWords } from '../../run-activity/working.ts';
import type { Shell } from '../../shell.ts';
import { didAction } from '../../tips/actions.ts';
import { ALT_USED } from '../../title-bar/alt-used.ts';
import { createPeekCard, type PeekState } from './peek-card.ts';

/** Peeks kept to show again at once; the oldest goes first. */
const CACHE_PAGES = 30;
/** How long the pointer rests on a row before its peek is asked for. */
const DWELL_MS = 60;
/** How long a peek takes before the card says it is loading. */
const SLOW_MS = 250;

/** Why the card is open: it closes when that stops. */
type Via = 'alt' | 'key';

/** Keeps `peek`, the newest last, and drops the oldest past `CACHE_PAGES`. */
function remember(cache: Map<string, PagePeek>, peek: PagePeek): void {
  cache.delete(peek.id);
  cache.set(peek.id, peek);
  for (const old of cache.keys()) {
    if (cache.size <= CACHE_PAGES) break;
    cache.delete(old);
  }
}

/** What the sidebar's events ask of the peek (see `listenForPeek`). */
export interface Peek {
  /** Peeks at page `id` beside its row, or closes the peek if it shows it. */
  toggle(id: string): void;
  close(): void;
  /** The pointer is over the row of `id`, or over none. */
  hover(id: string | undefined): void;
  /** Alt went down or up. */
  alt(down: boolean): void;
  /** Esc: closes the peek and says whether there was one to close. */
  escape(): boolean;
  /** Focus moved to the row of `id`, or to none. */
  focusMoved(id: string | undefined): void;
  /** The tree was drawn again: a page that went or changed. */
  treeDrawn(): void;
  /** The window lost focus: Alt's release won't be seen. */
  blurred(): void;
}

/**
 * Peek at a page from the sidebar without opening it (#1224): hold Alt over
 * a row, or press Space on the focused row. The card never takes focus,
 * loads one page at a time, and closes when the pointer leaves, Esc is
 * pressed, Alt is let go or focus moves to another row.
 */
export function createPeek(
  shell: Shell,
  { row }: { row(id: string): HTMLElement | undefined },
): Peek {
  const card = createPeekCard();
  const requests = latestAnswer();
  /** Peeks by page, each valid while the page's `updatedAt` is the same. */
  const cache = new Map<string, PagePeek>();
  let altDown = false;
  let hovered: string | undefined;
  let shown: { id: string; via: Via } | undefined;
  let timers: ReturnType<typeof setTimeout>[] = [];

  function fresh(page: Page): PagePeek | undefined {
    const kept = cache.get(page.id);
    return kept?.updatedAt === page.updatedAt ? kept : undefined;
  }

  /** The agents working in the page now, in words, if any do. */
  function working(id: string): string | undefined {
    const runs = runsOnPage(runActivityOf(shell.api).list(), id);
    return runs.length > 0 ? workingWords(runs) : undefined;
  }

  function draw(id: string, state: PeekState): void {
    const page = shell.pagesById.get(id);
    const at = row(id);
    if (page && at) card.show(page, state, at);
    else close();
  }

  function close(): void {
    if (!shown) return;
    for (const timer of timers) clearTimeout(timer);
    timers = [];
    requests.drop();
    row(shown.id)?.removeAttribute('aria-describedby');
    shown = undefined;
    card.hide();
  }

  function load(id: string): void {
    const asked = requests.ask();
    let answered = false;
    // Only a slow answer shows "Loading…"; one that came never goes back to it.
    timers.push(
      setTimeout(() => {
        if (!answered) draw(id, { kind: 'loading' });
      }, SLOW_MS),
    );
    timers.push(
      setTimeout(() => {
        shell.api
          .call('pages.peek', { id })
          .then((peek) => {
            answered = true;
            if (asked.stale() || shown?.id !== id) return;
            remember(cache, peek);
            draw(id, { kind: 'ready', peek, working: working(id) });
          })
          .catch(() => {
            answered = true;
            if (!asked.stale() && shown?.id === id)
              draw(id, { kind: 'failed' });
          });
      }, DWELL_MS),
    );
  }

  function open(id: string, via: Via): void {
    const page = shell.pagesById.get(id);
    const at = row(id);
    if (!shell.connected || !page || !at) return;
    if (shown?.id === id) {
      shown = { id, via };
      return;
    }
    close();
    shown = { id, via };
    at.setAttribute('aria-describedby', card.element.id);
    didAction('page-peeked');
    // An Alt used for a peek is not an Alt pressed on its own: the title
    // bar's menu must not open when it is let go.
    if (via === 'alt') document.dispatchEvent(new Event(ALT_USED));
    const kept = fresh(page);
    if (kept) draw(id, { kind: 'ready', peek: kept, working: working(id) });
    else load(id);
  }

  return {
    toggle(id) {
      if (shown?.id === id) close();
      else open(id, 'key');
    },
    close,
    hover(id) {
      hovered = id;
      if (altDown && id) open(id, 'alt');
      else if (shown?.via === 'alt' && shown.id !== id) close();
    },
    alt(down) {
      altDown = down;
      if (down && hovered) open(hovered, 'alt');
      else if (!down && shown?.via === 'alt') close();
    },
    escape() {
      const was = shown !== undefined;
      close();
      return was;
    },
    focusMoved(id) {
      if (shown?.via === 'key' && id !== shown.id) close();
    },
    treeDrawn() {
      if (!shown) return;
      const { id, via } = shown;
      const page = shell.pagesById.get(id);
      if (!page || !row(id)) return close();
      // The page changed since: ask again, and show its new words.
      if (!fresh(page)) {
        close();
        open(id, via);
      }
    },
    blurred() {
      altDown = false;
      close();
    },
  };
}
