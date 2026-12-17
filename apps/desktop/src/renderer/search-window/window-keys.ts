import { isMac } from '../shell.ts';
import type { PreviewPane } from './preview-pane.ts';

/** What the window's keys act on. */
export interface WindowKeyTargets {
  /** Whether the filter row shows (commands have none). */
  tools: boolean;
  filter(): void;
  sort(): void;
  preview: Pick<PreviewPane, 'available' | 'shown' | 'toggle' | 'scroll'>;
  /** The highlighted result's actions; false when there is nothing to act on. */
  actions: {
    /** Shows them, or hides them when they show. */
    toggle(): boolean;
    /** Shows them when the box has the caret at its end (→). */
    reveal(): boolean;
  };
}

/** PgUp and PgDn scroll the preview while it shows. */
function scrollKey(event: KeyboardEvent, preview: WindowKeyTargets['preview']) {
  if (event.key !== 'PageDown' && event.key !== 'PageUp') return false;
  if (!preview.shown) return false;
  preview.scroll(event.key === 'PageDown' ? 1 : -1);
  return true;
}

/** → pressed with the caret at the end of the box, nothing selected. */
function arrowAtEnd(event: KeyboardEvent): boolean {
  const { target } = event;
  if (event.key !== 'ArrowRight' || !(target instanceof HTMLInputElement))
    return false;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
    return false;
  const end = target.value.length;
  return target.selectionStart === end && target.selectionEnd === end;
}

/** The Ctrl (Cmd) keys: Preview, Actions and Filter. */
function modKeyAction(
  event: KeyboardEvent,
  { tools, filter, preview, actions }: WindowKeyTargets,
): boolean {
  const key = event.key.toLowerCase();
  if (key === 'i' && preview.available) {
    // Holding the keys down would flicker the pane.
    if (!event.repeat) preview.toggle();
    return true;
  }
  if (key === 'k') return actions.toggle();
  if (key !== 'f' || !tools) return false;
  filter();
  return true;
}

/**
 * The keys the search window adds to the box's: Ctrl+F (Filter), Alt+S
 * (Sort), Ctrl+I (Preview), Ctrl+K and → at the end of the box (the
 * result's Actions) and PgUp, PgDn (scroll the preview). True when one took
 * the key.
 */
export function windowKey(
  event: KeyboardEvent,
  targets: WindowKeyTargets,
): boolean {
  if (arrowAtEnd(event)) return targets.actions.reveal();
  const modKey = isMac() ? event.metaKey : event.ctrlKey;
  if (event.altKey) {
    const sorts = event.key.toLowerCase() === 's' && !modKey && !event.shiftKey;
    if (!sorts || !targets.tools) return false;
    targets.sort();
    return true;
  }
  if (event.shiftKey) return false;
  if (!modKey) return scrollKey(event, targets.preview);
  return modKeyAction(event, targets);
}
