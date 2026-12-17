import type { PaletteHit } from '../palette-hits.ts';

/**
 * One thing to do to a search result from its menu (#1494): the same
 * commands the item's own menu has, run without opening it.
 */
export interface ResultAction {
  label: string;
  /** The key that does the same elsewhere, shown at the end. */
  keys?: string;
  /** Takes something for good, or can't be undone: shown in red. */
  danger?: boolean;
  /** Starts a new group, with a line before it. */
  separator?: boolean;
  /**
   * It opens something (a page, a dialog): the window closes first. Other
   * actions leave the window open and search again.
   */
  leaves?: boolean;
  run?(): void | Promise<void>;
  /** A second level of actions (Move to project…, a confirm). */
  more?(): ResultAction[];
}

/** Gives the actions a feature offers for a result, or none. */
export type ActionSource = (hit: PaletteHit) => ResultAction[] | undefined;

const sources = new Set<ActionSource>();

/**
 * Lets a feature offer actions on the results it owns (the page tree's own
 * menu, the runs list's), so the search window and the item's menu share
 * them. Returns what takes the source away again.
 */
export function addResultActions(source: ActionSource): () => void {
  sources.add(source);
  return () => sources.delete(source);
}

/** What the features offer for `hit`, in the order they were added. */
export function featureActions(hit: PaletteHit): ResultAction[] {
  return [...sources].flatMap((source) => source(hit) ?? []);
}

/** Whether a result has a menu: every kind but a command. */
export const hasActions = (hit: PaletteHit): boolean => hit.kind !== 'command';
