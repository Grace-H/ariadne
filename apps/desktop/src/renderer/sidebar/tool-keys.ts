/**
 * The tool bar's keys (#1217): the arrows, Home and End move along the bar
 * (one tab stop, as a toolbar has), and Alt with an arrow moves a view in
 * the order, saying where it went.
 */
import { SIDEBAR_BAR_SLOTS, type Project } from '@ariadne/contracts';
import { nudgeView } from './bar-order.ts';
import {
  barStops,
  viewOf,
  type Placed,
  type ToolBarDom,
} from './tool-bar-dom.ts';
import type { ToolMenu } from './tool-menu.ts';
import { TOOL_BAR_VIEWS } from './tool-bar-views.ts';

export interface ToolKeysOptions {
  menu: ToolMenu;
  placed(): Placed;
  saveOrder(project: Project, views: string[]): void;
  /** The view whose button now holds the bar's tab stop (none for ⋯). */
  focused(id: string | undefined): void;
}

/** The line a screen reader hears after a view moved to `spot`. */
function movedText(id: string, spot: number, count: number): string {
  const label = TOOL_BAR_VIEWS.find((spec) => spec.id === id)?.label ?? id;
  return spot >= SIDEBAR_BAR_SLOTS
    ? `${label} moved behind More, place ${spot + 1} of ${count}`
    : `${label} moved to place ${spot + 1} of ${count}`;
}

/** Where the arrow `key` goes among `count` buttons from `at`, if it moves. */
function stopFor(key: string, at: number, count: number): number | undefined {
  const to =
    key === 'ArrowRight'
      ? at + 1
      : key === 'ArrowLeft'
        ? at - 1
        : key === 'Home'
          ? 0
          : key === 'End'
            ? count - 1
            : undefined;
  return to === undefined ? undefined : (to + count) % count;
}

export function watchToolKeys(dom: ToolBarDom, options: ToolKeysOptions): void {
  const { root, more, moreButton, status } = dom;

  /** Alt+arrow: moves the view one place, and says where it went. */
  function nudge(id: string, by: -1 | 1): boolean {
    const { project, ordered } = options.placed();
    const next = project ? nudgeView(ordered, id, by) : undefined;
    if (!project || !next) return false;
    status.textContent = movedText(id, next.indexOf(id), next.length);
    options.saveOrder(project, next);
    // The save shows at once; keep the keyboard on the moved button.
    queueMicrotask(() => {
      const moved = document.querySelector<HTMLElement>(
        `#sidebar [data-tool="${CSS.escape(id)}"]`,
      );
      if (!moved || moved.hidden) return;
      if (more.contains(moved)) options.menu.open();
      moved.focus();
    });
    return true;
  }

  /** Alt with the arrows that go along `axis`: the id and which way. */
  const altMove = (event: KeyboardEvent, back: string, forward: string) => {
    const id = viewOf(event.target);
    if (!event.altKey || !id) return undefined;
    if (event.key !== back && event.key !== forward) return undefined;
    return { id, by: event.key === back ? (-1 as const) : (1 as const) };
  };

  root.addEventListener('keydown', (event) => {
    const stops = barStops(dom);
    const at = stops.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    const move = altMove(event, 'ArrowLeft', 'ArrowRight');
    if (move) {
      // At an end nothing moves, and Alt+arrow stays the app's Back and Forward.
      if (nudge(move.id, move.by)) event.preventDefault();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const to = stopFor(event.key, at, stops.length);
    if (to !== undefined) {
      event.preventDefault();
      stops[to]?.focus();
    } else if (event.key === 'ArrowDown' && event.target === moreButton) {
      event.preventDefault();
      options.menu.open('first');
    }
  });

  more.addEventListener('keydown', (event) => {
    const move = altMove(event, 'ArrowUp', 'ArrowDown');
    if (!move) return;
    if (nudge(move.id, move.by)) event.preventDefault();
  });

  root.addEventListener('focusin', (event) =>
    options.focused(viewOf(event.target)),
  );
}
