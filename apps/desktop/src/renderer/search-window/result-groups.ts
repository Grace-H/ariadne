import type { PaletteHit } from '../palette-hits.ts';
import { tabCounts, tabOfHit, type HitTotals, type KindTab } from './kinds.ts';

/** The heading over the best row of a search of every kind. */
export const TOP_RESULT = 'Top result';

/** Each kind's group in the results, in the order the groups show. */
const GROUPS: readonly [PaletteHit['kind'], string][] = [
  ['page', 'Pages'],
  ['task', 'Tasks'],
  ['chat', 'Chats'],
  ['run', 'Runs'],
  ['mail', 'Mail'],
  ['event', 'Calendar'],
  ['file', 'Files'],
  ['tab', 'Open tabs'],
  ['site', 'Sites'],
  ['command', 'Commands'],
];

/** Where a group's Show all goes, and how many it would list. */
export interface ShowAll {
  tab: KindTab;
  count: number;
}

export interface ArrangedResults {
  /** The rows in the order shown, each with the heading it is under. */
  hits: PaletteHit[];
  /** Show all N for the groups that hold more than they list. */
  showAll: Map<string, ShowAll>;
}

/** A task key typed alone, `T-3` or `t3`. */
const TASK_KEY = /^t-?(\d+)$/i;

/**
 * The row a search of every kind puts first: a command whose title starts
 * as typed (typing "new task" then Enter makes one), the task whose key was
 * typed, a page or task whose title matched, else the first row.
 */
function topResult(
  found: readonly PaletteHit[],
  words: string,
): PaletteHit | undefined {
  const best = found.find((hit) => hit.best);
  if (best) return best;
  const key = TASK_KEY.exec(words.trim());
  const keyed =
    key &&
    found.find(
      (hit) => hit.kind === 'task' && hit.key?.toLowerCase() === `t-${key[1]}`,
    );
  if (keyed) return keyed;
  const titled = (kind: PaletteHit['kind']) =>
    found.find((hit) => hit.kind === kind && hit.titleMatch && !hit.related);
  return titled('page') ?? titled('task') ?? found[0];
}

/** The Top result of a search with words and more than one row. */
function topFor(
  found: readonly PaletteHit[],
  words: string,
): PaletteHit | undefined {
  return found.length > 1 && words.trim() ? topResult(found, words) : undefined;
}

/**
 * Puts what a search found into groups by kind (#1695). Under All, the
 * best row goes first as the Top result and each group says Show all when
 * there are more than it lists; sorted by date, no row is the best match,
 * so there is no Top result. One kind lists its rows without headings,
 * except Browser, whose open tabs and sites stay apart.
 */
export function arrangeResults(
  found: readonly PaletteHit[],
  {
    tab,
    totals,
    words,
    sorted = false,
  }: { tab: KindTab; totals: HitTotals; words: string; sorted?: boolean },
): ArrangedResults {
  const showAll = new Map<string, ShowAll>();
  if (tab !== 'all' && tab !== 'browser') {
    return { hits: found.map(withoutSection), showAll };
  }
  const top = tab === 'all' && !sorted ? topFor(found, words) : undefined;
  const hits: PaletteHit[] = top ? [{ ...top, section: TOP_RESULT }] : [];
  const counts = tabCounts(totals);
  for (const [kind, section] of GROUPS) {
    const rows = found.filter((hit) => hit.kind === kind && hit !== top);
    if (rows.length === 0) continue;
    hits.push(...rows.map((hit) => ({ ...hit, section })));
    const own = tabOfHit(kind);
    const count = own && counts[own];
    const listed = found.filter((hit) => tabOfHit(hit.kind) === own).length;
    const given = [...showAll.values()].some((each) => each.tab === own);
    if (tab === 'all' && own && count && count > listed && !given)
      showAll.set(section, { tab: own, count });
  }
  return { hits, showAll };
}

function withoutSection(hit: PaletteHit): PaletteHit {
  if (hit.section === undefined) return hit;
  const rest = { ...hit };
  delete rest.section;
  return rest;
}

/**
 * The first row of the group before or after the one row `active` is in
 * (Ctrl+↑ ↓), round the ends; `active` itself when there is one group.
 */
export function groupStart(
  hits: readonly PaletteHit[],
  active: number,
  step: 1 | -1,
): number {
  const starts = hits.flatMap((hit, index) =>
    index === 0 || hit.section !== hits[index - 1]?.section ? [index] : [],
  );
  if (starts.length < 2) return active;
  const mine = starts.findLastIndex((start) => start <= active);
  const next = (mine + step + starts.length) % starts.length;
  return starts[next]!;
}
