/**
 * The tool bar's order, as pure rules (#1217): which views a project's bar
 * shows, which wait behind ⋯, and what a drag or a key does to the order.
 * One list holds them all; the first `SIDEBAR_BAR_SLOTS` are the bar.
 */
import { SIDEBAR_BAR_SLOTS } from '@ariadne/contracts';

/**
 * The views to show, in order: those `saved` lists first (ones this project
 * does not have are skipped), then the rest in their usual order. Each id
 * comes once.
 */
export function orderViews(
  available: readonly string[],
  saved: readonly string[],
): string[] {
  const has = new Set(available);
  const first = [...new Set(saved)].filter((id) => has.has(id));
  const named = new Set(first);
  return [...first, ...available.filter((id) => !named.has(id))];
}

/** The ordered views split into the bar's and the ones behind ⋯. */
export function splitBar(
  ordered: readonly string[],
  slots = SIDEBAR_BAR_SLOTS,
): { bar: string[]; more: string[] } {
  // Behind ⋯ only when more than the bar holds; never a lone ⋯ for nothing.
  return { bar: ordered.slice(0, slots), more: ordered.slice(slots) };
}

/**
 * `ordered` with `id` moved to `index` of the new list (past the end means
 * last). Dropping on the bar's last slot or the first behind ⋯ is just an
 * index: the view that crosses the line takes the other's place on its side.
 */
export function moveView(
  ordered: readonly string[],
  id: string,
  index: number,
): string[] {
  const rest = ordered.filter((each) => each !== id);
  if (rest.length === ordered.length) return [...ordered];
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** Where a drop lands: before view `before`, or last on a side. */
export type DropTarget =
  { before: string } | { after: string } | { side: 'bar' | 'more' };

/**
 * The index `id` takes in the new list for a drop on `target`, or
 * undefined for a drop that changes nothing.
 */
export function dropIndex(
  ordered: readonly string[],
  id: string,
  target: DropTarget,
  slots = SIDEBAR_BAR_SLOTS,
): number | undefined {
  const rest = ordered.filter((each) => each !== id);
  let index: number;
  if ('before' in target) index = rest.indexOf(target.before);
  else if ('after' in target) index = rest.indexOf(target.after) + 1;
  // The bar's last slot, or the first place behind ⋯.
  else index = target.side === 'bar' ? slots - 1 : slots;
  if (index < 0 || index === ordered.indexOf(id)) return undefined;
  return Math.min(index, rest.length);
}

/** `id` one place earlier (-1) or later (1), or undefined at an end. */
export function nudgeView(
  ordered: readonly string[],
  id: string,
  by: -1 | 1,
): string[] | undefined {
  const from = ordered.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= ordered.length) return undefined;
  return moveView(ordered, id, to);
}
