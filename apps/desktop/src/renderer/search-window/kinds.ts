import { MAX_SEARCH_TOTAL, type SearchKind } from '@ariadne/contracts';
import type { IconName } from '../icons.ts';
import type { PaletteHit } from '../palette-hits.ts';

/**
 * The search window's kind tabs (#1695): All, then each kind, the last
 * four under More. Browser holds open tabs and sites together.
 */
export type KindTab =
  | 'all'
  | 'page'
  | 'task'
  | 'run'
  | 'chat'
  | 'mail'
  | 'event'
  | 'file'
  | 'browser';

export interface KindTabSpec {
  tab: KindTab;
  label: string;
  icon?: IconName;
  /** Listed under More rather than in the row. */
  more: boolean;
  /** In the row, but under More while the window is narrow (760 px). */
  moreWhenNarrow?: boolean;
}

export const KIND_TABS: readonly KindTabSpec[] = [
  { tab: 'all', label: 'All', more: false },
  { tab: 'page', label: 'Pages', icon: 'pages', more: false },
  { tab: 'task', label: 'Tasks', icon: 'tasks', more: false },
  { tab: 'run', label: 'Runs', icon: 'agents', more: false },
  {
    tab: 'chat',
    label: 'Chats',
    icon: 'chat',
    more: false,
    moreWhenNarrow: true,
  },
  { tab: 'mail', label: 'Mail', icon: 'mail', more: true },
  { tab: 'event', label: 'Calendar', icon: 'calendar', more: true },
  { tab: 'file', label: 'Files', icon: 'file', more: true },
  { tab: 'browser', label: 'Browser', icon: 'browser', more: true },
];

/** The tab a search's kind shows under: none is All, tabs and sites are Browser. */
export function tabOfKind(kind: SearchKind | undefined): KindTab {
  if (kind === undefined) return 'all';
  if (kind === 'tab' || kind === 'web') return 'browser';
  return kind;
}

/** The kind a tab narrows to: Browser narrows to sites, open tabs come along. */
export function kindOfTab(tab: KindTab): SearchKind | undefined {
  if (tab === 'all') return undefined;
  if (tab === 'browser') return 'web';
  return tab;
}

/** The tab `step` places from `tab`, round the ends (Tab, Shift+Tab). */
export function nextTab(tab: KindTab, step: 1 | -1): KindTab {
  const at = KIND_TABS.findIndex((spec) => spec.tab === tab);
  const next = (at + step + KIND_TABS.length) % KIND_TABS.length;
  return KIND_TABS[next]!.tab;
}

/** How many of each kind of row a search found in all, as the host counted. */
export type HitTotals = Partial<Record<PaletteHit['kind'], number>>;

/** The tab a row's kind belongs to; commands belong to none. */
export function tabOfHit(kind: PaletteHit['kind']): KindTab | undefined {
  switch (kind) {
    case 'command':
      return undefined;
    case 'tab':
    case 'site':
      return 'browser';
    default:
      return kind;
  }
}

/** Each tab's count from `totals`, All the sum of the rest. */
export function tabCounts(totals: HitTotals): Partial<Record<KindTab, number>> {
  const counts: Partial<Record<KindTab, number>> = {};
  let all = 0;
  for (const [kind, total] of Object.entries(totals) as [
    PaletteHit['kind'],
    number,
  ][]) {
    const tab = tabOfHit(kind);
    if (!tab) continue;
    counts[tab] = (counts[tab] ?? 0) + total;
    all += total;
  }
  counts.all = all;
  return counts;
}

/** A count as a tab or Show all says it: past the host's cap, `500+`. */
export function countText(count: number): string {
  return count >= MAX_SEARCH_TOTAL ? `${MAX_SEARCH_TOTAL}+` : String(count);
}
