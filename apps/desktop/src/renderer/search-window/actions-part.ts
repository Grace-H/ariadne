import type { PaletteHit } from '../palette-hits.ts';
import { didAction } from '../tips/actions.ts';
import type { Shell } from '../shell.ts';
import { isMac } from '../shell.ts';
import type { Hint } from './hint-bar.ts';
import { secondAction } from './second-action.ts';
import { hitActions, type HitActionDeps } from './hit-actions.ts';
import {
  featureActions,
  hasActions,
  type ResultAction,
} from './result-actions.ts';
import { createResultMenu } from './result-menu.ts';
import type { WindowKeyTargets } from './window-keys.ts';

/** How long changes made elsewhere are gathered before the results follow. */
const CHANGED_AFTER_MS = 300;

/** What the actions on a result need from the search window. */
export interface ActionsOptions {
  /** Chooses the highlighted row: Enter, or Ctrl+Enter for its second action. */
  choose(action: 'open' | 'second'): void;
  /** The label of the highlighted row's second action, if it has one. */
  second(hit: PaletteHit): string | undefined;
  /** Searches again, the keys staying where they are. */
  refresh(): void;
  /** Closes the window, without taking the keys back. */
  leave(): void;
  stars: HitActionDeps['stars'];
}

/**
 * The actions on a result (#1494), as the search window wires them: the
 * menu that takes the results' place, the keys that open it (Ctrl+K, → at
 * the end of the box), its hint, and what the row's ⋯ and right-click call.
 */
export function createActionsPart(
  shell: Shell,
  input: HTMLInputElement,
  list: HTMLElement,
  options: ActionsOptions,
) {
  const mod = isMac() ? '⌘' : 'Ctrl';
  /** The row the keys are on, which the actions are for. */
  let highlighted: PaletteHit | undefined;
  const actionsFor = (hit: PaletteHit): ResultAction[] => {
    const second = hit.kind === 'page' ? undefined : options.second(hit);
    return [
      { label: 'Open', keys: '↵', run: () => options.choose('open') },
      ...(second
        ? [
            {
              label: second,
              keys: `${mod} ↵`,
              run: () => options.choose('second'),
            },
          ]
        : []),
      ...featureActions(hit),
      ...hitActions({ shell, stars: options.stars }, hit),
    ];
  };
  const menu = createResultMenu({
    input,
    list,
    actionsFor,
    leave: options.leave,
    refresh: options.refresh,
    onError: shell.showError,
  });
  // A paste or an edit the menu didn't see changes what the results are.
  input.addEventListener('input', menu.close);
  // The notice (and its Undo) shows over the window: pressing it must not
  // take the keys out of the box, which would close search.
  document.getElementById('notice')?.addEventListener('mousedown', (event) => {
    if (!list.closest('#palette')?.hasAttribute('hidden'))
      event.preventDefault();
  });
  // An Undo, or a change in another window, shows in the results at once.
  let changed: ReturnType<typeof setTimeout> | undefined;
  let later = false;
  shell.api.onHostEvent(({ event }) => {
    if (event !== 'tasks.changed' && event !== 'pages.changed') return;
    clearTimeout(changed);
    // Rows must not move under an open menu: the results follow once it closes.
    changed = setTimeout(() => {
      if (menu.isOpen) later = true;
      else options.refresh();
    }, CHANGED_AFTER_MS);
  });
  const available = () =>
    highlighted && hasActions(highlighted) ? highlighted : undefined;
  const keys: WindowKeyTargets['actions'] = {
    toggle() {
      const hit = available();
      if (menu.isOpen) menu.close();
      else if (hit) {
        menu.open(hit);
        didAction('search-actions-key');
      }
      return menu.isOpen || hit !== undefined;
    },
    reveal() {
      const hit = available();
      if (!hit || menu.isOpen) return false;
      menu.open(hit);
      didAction('search-actions-key');
      return true;
    },
  };
  return {
    element: menu.element,
    keys,
    key: menu.key,
    open(hit: PaletteHit): void {
      menu.open(hit);
      didAction('search-actions-clicked');
    },
    close(): void {
      menu.close();
      if (later) {
        later = false;
        options.refresh();
      }
    },
    menuHints: () => menu.hints(mod),
    highlight(hit: PaletteHit | undefined): void {
      highlighted = hit;
      menu.sync();
    },
    /** The Ctrl+K hint, while a result with actions has the keys. */
    hints(): Hint[] {
      const hit = available();
      return hit
        ? [{ keys: `${mod} K`, label: 'Actions', run: () => menu.open(hit) }]
        : [];
    },
  };
}

/** What the actions need of the search palette, which is made after them. */
export function paletteActions(
  shell: Shell,
  shortcuts: () => HitActionDeps['stars'],
  palette: () => {
    chooseActive(action: 'open' | 'second'): void;
    refresh(): void;
    hide(restoreFocus?: boolean): void;
  },
): ActionsOptions {
  return {
    choose: (action) => palette().chooseActive(action),
    second: (hit) => secondAction(shell, hit)?.label,
    refresh: () => palette().refresh(),
    leave: () => palette().hide(false),
    stars: {
      isStarred: (target) => shortcuts().isStarred(target),
      toggle: (target) => shortcuts().toggle(target),
    },
  };
}
