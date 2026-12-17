import type { HostSearchKind, SearchSort } from '@ariadne/contracts';
import type { WorkspaceDb } from '../db/index.ts';
import type { KindHit } from './sources.ts';

/** When an item was created and last changed, as the host stores times. */
interface ItemDates {
  created: string;
  changed: string;
}

/**
 * The dates of pages and tasks by id: a search hit of these two carries
 * none, so ordering them by date looks them up, once for all hits asked.
 */
export interface SortDates {
  page?(ids: readonly string[]): Map<string, ItemDates>;
  task?(ids: readonly string[]): Map<string, ItemDates>;
}

/** Looks up the dates of `table`'s rows `ids`, in one statement. */
function datesIn(
  db: WorkspaceDb,
  table: 'pages' | 'tasks',
  ids: readonly string[],
): Map<string, ItemDates> {
  const dates = new Map<string, ItemDates>();
  if (ids.length === 0) return dates;
  const rows = db.$client
    .prepare<[string], { id: string; created: string; changed: string }>(
      `SELECT id, created_at AS created, updated_at AS changed
       FROM ${table} WHERE id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids));
  for (const { id, ...row } of rows) dates.set(id, row);
  return dates;
}

/** The lookups of pages and tasks in `db`. */
export function sortDatesOf(db: WorkspaceDb): SortDates {
  return {
    page: (ids) => datesIn(db, 'pages', ids),
    task: (ids) => datesIn(db, 'tasks', ids),
  };
}

/**
 * The time of each hit that `sort` orders by, undefined for one with no
 * date (a site never visited). Chats, runs, mail, events and sites hold
 * one date each, which stands for both created and changed.
 */
function timesOf<K extends HostSearchKind>(
  kind: K,
  hits: readonly KindHit<K>[],
  sort: SearchSort,
  lookup: SortDates,
): (string | undefined)[] {
  const known = (hit: object) => hit as Record<string, unknown>;
  const own = (field: string) =>
    hits.map((hit) => {
      const value = known(hit)[field];
      return typeof value === 'string' ? value : undefined;
    });
  if (kind === 'page' || kind === 'task') {
    const ids = hits.map((hit) => known(hit)['id'] as string);
    const dates = kind === 'page' ? lookup.page?.(ids) : lookup.task?.(ids);
    const field = sort === 'changed' ? 'changed' : 'created';
    return hits.map((hit) => dates?.get(known(hit)['id'] as string)?.[field]);
  }
  switch (kind) {
    case 'chat':
      return own('updatedAt');
    case 'run':
      return own('createdAt');
    case 'mail':
      return own('date');
    case 'event':
      return own('start');
    default:
      return own('visitedAt');
  }
}

/**
 * `hits` of one kind in the order `sort` asks for: most recently changed,
 * newest created or oldest created first. Hits with no date stay last, in
 * the order they came (best match), and equal times keep it too.
 */
export function sortedHits<K extends HostSearchKind>(
  kind: K,
  hits: KindHit<K>[],
  sort: SearchSort | undefined,
  lookup: SortDates,
): KindHit<K>[] {
  if (sort === undefined || hits.length < 2) return hits;
  const times = timesOf(kind, hits, sort, lookup).map((time) =>
    time === undefined ? Number.NaN : Date.parse(time),
  );
  const order = hits.map((_, index) => index);
  const sign = sort === 'oldest' ? 1 : -1;
  order.sort((a, b) => {
    const left = times[a] as number;
    const right = times[b] as number;
    if (Number.isNaN(left) || Number.isNaN(right))
      return Number.isNaN(left) === Number.isNaN(right)
        ? a - b
        : Number.isNaN(left)
          ? 1
          : -1;
    return left === right ? a - b : sign * (left - right);
  });
  return order.map((index) => hits[index] as KindHit<K>);
}
