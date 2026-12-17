import { isMac } from '../shell.ts';
import type { PreviewPane } from './preview-pane.ts';

/** What the window's keys act on. */
export interface WindowKeyTargets {
  /** Whether the filter row shows (commands have none). */
  tools: boolean;
  filter(): void;
  sort(): void;
  preview: Pick<PreviewPane, 'available' | 'shown' | 'toggle' | 'scroll'>;
}

/** PgUp and PgDn scroll the preview while it shows. */
function scrollKey(event: KeyboardEvent, preview: WindowKeyTargets['preview']) {
  if (event.key !== 'PageDown' && event.key !== 'PageUp') return false;
  if (!preview.shown) return false;
  preview.scroll(event.key === 'PageDown' ? 1 : -1);
  return true;
}

/**
 * The keys the search window adds to the box's: Ctrl+F (Filter), Alt+S
 * (Sort), Ctrl+I (Preview) and PgUp, PgDn (scroll the preview). True when
 * one took the key.
 */
export function windowKey(
  event: KeyboardEvent,
  { tools, filter, sort, preview }: WindowKeyTargets,
): boolean {
  const modKey = isMac() ? event.metaKey : event.ctrlKey;
  const key = event.key.toLowerCase();
  if (event.altKey) {
    if (modKey || event.shiftKey || key !== 's' || !tools) return false;
    sort();
    return true;
  }
  if (event.shiftKey) return false;
  if (!modKey) return scrollKey(event, preview);
  if (key === 'i' && preview.available) {
    // Holding the keys down would flicker the pane.
    if (!event.repeat) preview.toggle();
    return true;
  }
  if (key !== 'f' || !tools) return false;
  filter();
  return true;
}
