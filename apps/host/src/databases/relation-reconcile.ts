import { MAX_LINKS, type Property } from '@ariadne/contracts';
import type { Tx } from '../page-rows.ts';
import { partnerOf } from './relation-pairs.ts';
import { requireValueTable } from './value-tables.ts';

/** The ids a relation value holds. */
const idsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];

/**
 * Makes both sides of the two-way relation `property` agree after it came
 * back from a snapshot (#1421): partner values written while it was gone
 * and links it comes back with each show on the other side too, so a link
 * is never on one side alone. Links to rows in the trash count, since both
 * sides keep them unseen. Answers with whether any value changed.
 */
export function reconcile(tx: Tx, property: Property): boolean {
  const partner = partnerOf(tx, property);
  if (!partner) return false;
  const mine = requireValueTable(tx, property.databaseId);
  const theirs = requireValueTable(tx, partner.databaseId);
  const mineRows = new Set(mine.rowIds(tx));
  const theirRows = new Set(theirs.rowIds(tx));
  const here = new Map<string, string[]>();
  const there = new Map<string, string[]>();
  for (const { rowId, value } of mine.all(tx, property.id)) {
    here.set(rowId, idsOf(value));
  }
  for (const { rowId, value } of theirs.all(tx, partner.id)) {
    there.set(rowId, idsOf(value));
  }
  const gained = (
    side: Map<string, string[]>,
    ids: string[],
    row: string,
    exists: Set<string>,
  ) => {
    const have = side.get(row) ?? [];
    const missing = exists.has(row)
      ? ids.filter((id) => !have.includes(id))
      : [];
    if (missing.length === 0) return false;
    // A row holds at most MAX_LINKS links: any beyond stay on one side.
    side.set(row, [...have, ...missing].slice(0, MAX_LINKS));
    return true;
  };
  let hereChanged = false;
  let thereChanged = false;
  // Every link each side holds, shown on the row it names.
  const linked = (from: Map<string, string[]>) => {
    const byTarget = new Map<string, string[]>();
    for (const [row, ids] of from) {
      for (const id of ids)
        byTarget.set(id, [...(byTarget.get(id) ?? []), row]);
    }
    return byTarget;
  };
  for (const [target, rows] of linked(here)) {
    if (gained(there, rows, target, theirRows)) thereChanged = true;
  }
  for (const [target, rows] of linked(there)) {
    if (gained(here, rows, target, mineRows)) hereChanged = true;
  }
  const rewrite = (
    table: typeof mine,
    id: string,
    side: Map<string, string[]>,
  ) => {
    table.clear(tx, id);
    table.insert(
      tx,
      id,
      [...side]
        .filter(([, ids]) => ids.length > 0)
        .map(([rowId, value]) => ({ rowId, value })),
    );
  };
  if (hereChanged) rewrite(mine, property.id, here);
  if (thereChanged) rewrite(theirs, partner.id, there);
  return hereChanged || thereChanged;
}
