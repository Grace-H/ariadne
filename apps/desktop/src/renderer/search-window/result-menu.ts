import { latestAnswer } from '../latest-answer.ts';
import type { PaletteHit } from '../palette-hits.ts';
import type { Hint } from './hint-bar.ts';
import type { ResultAction } from './result-actions.ts';
import {
  drawActions,
  drawHead,
  menuElements,
  pointAt,
  type Level,
} from './result-menu-draw.ts';
import { menuHints, menuKey, pressKey } from './result-menu-keys.ts';
import { runAction } from './result-menu-run.ts';

export interface ResultMenuOptions {
  input: HTMLInputElement;
  /** The results, which the actions take the place of while they show. */
  list: HTMLElement;
  /** The actions of `hit`, first level. */
  actionsFor(hit: PaletteHit): ResultAction[];
  /** An action that opens something is about to run: close the window. */
  leave(): void;
  /** An action that stays in the window ran: search again. */
  refresh(): void;
  onError(error: unknown): void;
}

export interface ResultMenu {
  /** The actions, beside the results. */
  readonly element: HTMLElement;
  readonly isOpen: boolean;
  open(hit: PaletteHit): void;
  close(): void;
  /** Takes the keys the actions use while they show; true when it did. */
  key(event: KeyboardEvent): boolean;
  /** The hints that replace the window's while the actions show. */
  hints(mod: string): Hint[] | undefined;
  /** Points the box at the action with the keys again, after a redraw. */
  sync(): void;
}

/**
 * A result's actions (#1494), shown in place of the results with the query
 * kept: ↑ ↓ move, ↵ or → run (→ opens a second level), ← or Esc go back one
 * level and then to the results. The box keeps the keys throughout, so
 * typing closes the menu and goes on in the query.
 */
export function createResultMenu(options: ResultMenuOptions): ResultMenu {
  const { input, list } = options;
  const { element, head, items } = menuElements();
  let target: PaletteHit | undefined;
  let levels: Level[] = [];
  /** What the box pointed at before the menu, to point there again. */
  let before: string | null = null;
  const runs = latestAnswer();

  const level = () => levels[levels.length - 1];
  const point = () => pointAt(items, input, level()?.active ?? 0);
  const isOpen = () => !element.hidden;

  function draw(): void {
    const shown = level();
    if (!shown || !target) return;
    drawHead(head, target.title, levels.length > 1 ? shown.title : undefined);
    drawActions(items, shown.actions, {
      hover(index) {
        shown.active = index;
        point();
      },
      press: run,
    });
    point();
  }

  function open(hit: PaletteHit): void {
    const actions = options.actionsFor(hit);
    if (actions.length === 0) return;
    if (!isOpen()) before = input.getAttribute('aria-activedescendant');
    target = hit;
    levels = [{ title: '', actions, active: 0 }];
    list.hidden = true;
    element.hidden = false;
    input.setAttribute('aria-controls', 'palette-actions-list');
    draw();
  }

  function close(): void {
    if (!isOpen()) return;
    runs.drop();
    element.hidden = true;
    list.hidden = false;
    levels = [];
    target = undefined;
    if (before) input.setAttribute('aria-activedescendant', before);
    else input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-controls', 'palette-results');
    list
      .querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }

  /** One level back, then out to the results. */
  function back(): void {
    if (levels.length > 1) {
      levels.pop();
      draw();
    } else close();
  }

  function run(index: number): void {
    const action = level()?.actions[index];
    if (!action) return;
    const next = action.more?.();
    if (next) {
      const title = action.label.replace(/…$/, '');
      if (next.length > 0) levels.push({ title, actions: next, active: 0 });
      draw();
      return;
    }
    close();
    runAction(action, runs, options);
  }

  /** Moves the keys to action `to`, round the ends. */
  function move(to: number): void {
    const shown = level();
    if (!shown) return;
    shown.active = (to + shown.actions.length) % shown.actions.length;
    point();
  }

  function key(event: KeyboardEvent): boolean {
    const shown = level();
    const found = isOpen() && shown ? menuKey(event) : undefined;
    if (!shown || !found) return false;
    const at = shown.active;
    switch (found.to) {
      case 'move':
        move(found.from(at));
        return true;
      case 'run':
        if (!event.repeat) run(at);
        return true;
      case 'open':
        if (shown.actions[at]?.more) run(at);
        return true;
      case 'back':
        back();
        return true;
      case 'none':
        return true;
      case 'close':
        // Typing goes on in the query, which the results answer.
        close();
        return false;
    }
  }

  return {
    element,
    get isOpen() {
      return isOpen();
    },
    open,
    close,
    key,
    sync: () => {
      if (isOpen()) point();
    },
    hints: (mod) =>
      isOpen()
        ? menuHints(mod, {
            deep: levels.length > 1,
            press: (name) => () => pressKey(input, name),
            back,
            close,
          })
        : undefined,
  };
}
