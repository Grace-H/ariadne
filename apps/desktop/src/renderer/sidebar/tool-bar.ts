/**
 * The sidebar's tool bar (#1217): one row of icon buttons for the chosen
 * project's views, seven slots, then ⋯ with the rest as a named menu. The
 * buttons are the views' own (the rows other modules made keep their
 * pressed state, counts and keys); this module only places them. The order
 * is the project's, saved with it, and a drag or Alt+arrow changes it.
 */
import type { Project } from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { createCountBadge } from '../count-badge.ts';
import { icon } from '../icons.ts';
import { fillNavRow, navRowTitle } from '../nav-row.ts';
import { orderViews, splitBar } from './bar-order.ts';
import {
  barStops,
  inOrder,
  menuStops,
  type Placed,
  type ToolBarDom,
} from './tool-bar-dom.ts';
import {
  TOOL_BAR_VIEWS,
  type OwnViewId,
  type ToolBarViewSpec,
} from './tool-bar-views.ts';
import { createToolDrag } from './tool-drag.ts';
import { watchToolKeys } from './tool-keys.ts';
import { createToolMenu } from './tool-menu.ts';

export interface ToolBarOptions {
  /** The bar (`role="toolbar"`), which also holds the rows views add. */
  root: HTMLElement;
  /** The menu behind ⋯, a sibling of the bar that starts hidden. */
  menu: HTMLElement;
  /** A polite line for screen readers: what a key moved. */
  status: HTMLElement;
  /** The project chosen, if any. */
  project(): Project | undefined;
  /** Saves the order of project `project`'s views (the whole list). */
  saveOrder(project: Project, views: string[]): void;
  /** Opens a view that is a part of the project (its Ctrl+K command). */
  openOwn(id: OwnViewId): void;
}

export interface ToolBar {
  /** Places the buttons for the project chosen now and its saved order. */
  render(): void;
}

/** A count's number in a button, 0 when it shows none. */
function waitingIn(button: HTMLElement): number {
  const pill = button.querySelector('.count-waiting:not([hidden])');
  return pill ? Number.parseInt(pill.textContent, 10) || 0 : 0;
}

/** ⋯, the button that opens the menu of the views past the bar's slots. */
function makeMoreButton(more: HTMLElement, toggle: () => void) {
  const made = button('', toggle, {
    id: 'open-tool-more',
    className: 'nav-row tool-more-button',
    title: 'More views',
  });
  made.append(
    icon('more'),
    el('span', { className: 'nav-label', textContent: 'More' }),
  );
  made.setAttribute('aria-expanded', 'false');
  made.setAttribute('aria-controls', more.id);
  return made;
}

/** Makes the buttons for the views that are parts of the project. */
function makeOwnButtons(
  root: HTMLElement,
  open: (id: OwnViewId) => void,
): Map<string, HTMLButtonElement> {
  const own = new Map<string, HTMLButtonElement>();
  for (const spec of TOOL_BAR_VIEWS) {
    if (spec.row || !spec.icon) continue;
    const made = button('', () => open(spec.id as OwnViewId), {
      id: `open-${spec.id}`,
      className: 'nav-row',
      title: spec.label,
    });
    fillNavRow(made, spec.icon, spec.label);
    root.append(made);
    own.set(spec.id, made);
  }
  return own;
}

/** Rows no view here owns stay, after the views. */
function strayRows(root: HTMLElement, known: Element[]): HTMLElement[] {
  return [...root.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && !known.includes(child),
  );
}

/** ⋯ is current while a view behind it shows, and says what waits there. */
function showMore(
  dom: ToolBarDom,
  badge: ReturnType<typeof createCountBadge>,
): void {
  const behind = menuStops(dom);
  dom.moreButton.dataset['current'] = String(
    behind.some((each) => each.getAttribute('aria-pressed') === 'true'),
  );
  const waiting = behind.reduce((sum, each) => sum + waitingIn(each), 0);
  badge.set({
    kind: 'waiting',
    value: waiting,
    words:
      waiting === 1
        ? '1 thing behind this needs you'
        : `${waiting} things behind this need you`,
  });
}

/** Keeps the bar right when views change their buttons under it. */
function watchBar(
  dom: ToolBarDom,
  on: { updateMore(): void; settle(): void; render(): void },
): void {
  // A view behind ⋯ opening, or a count there changing, shows on ⋯.
  new MutationObserver(on.updateMore).observe(dom.more, {
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-pressed', 'hidden', 'disabled'],
    childList: true,
    characterData: true,
  });
  // A host that comes and goes enables and disables the buttons; a count
  // changing inside one (a span, not a button) is none of this.
  new MutationObserver((records) => {
    if (records.some((record) => record.target instanceof HTMLButtonElement))
      on.settle();
  }).observe(dom.root, {
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'hidden'],
  });
  // A row another module adds later (a view's) is placed when it comes.
  new MutationObserver(on.render).observe(dom.root, { childList: true });
}

export function createToolBar(options: ToolBarOptions): ToolBar {
  const { root, menu: more, status } = options;
  // ⋯ toggles the menu, which is made from ⋯: the click comes later.
  const moreButton = makeMoreButton(more, () => toolMenu.toggle());
  const dom: ToolBarDom = { root, more, moreButton, status };
  const toolMenu = createToolMenu(dom);
  const moreBadge = createCountBadge(moreButton, 'corner');

  let placed: Placed = { project: undefined, ordered: [] };
  /** The view whose button holds the bar's one tab stop. */
  let rover: string | undefined;
  let holding = () => false;
  const own = makeOwnButtons(root, options.openOwn);

  /** The button that opens `spec`, once its module has made it. */
  function buttonOf(spec: ToolBarViewSpec): HTMLButtonElement | undefined {
    if (!spec.row) return own.get(spec.id);
    const found = document.getElementById(spec.row);
    return found instanceof HTMLButtonElement ? found : undefined;
  }

  /**
   * Gives a view's button what the bar needs: its id, a tooltip that names
   * it (the bar draws icons alone), and whether it shows and drags.
   */
  function adopt(
    spec: ToolBarViewSpec,
    each: HTMLButtonElement,
    shown: boolean,
    project: Project | undefined,
  ): void {
    // Set once, before a count adds its breakdown to the tooltip.
    if (each.dataset['tool'] === undefined)
      each.title = navRowTitle(
        spec.label,
        each.querySelector('kbd')?.textContent || undefined,
      );
    each.dataset['tool'] = spec.id;
    each.hidden = !shown;
    each.draggable = project !== undefined && shown;
  }

  /** Every button the bar places, by view id; sets the order of those shown. */
  function adoptAll(project: Project | undefined): Map<string, HTMLElement> {
    const buttons = new Map<string, HTMLElement>();
    const shownIds: string[] = [];
    for (const spec of TOOL_BAR_VIEWS) {
      const each = buttonOf(spec);
      if (!each) continue;
      // Whether the project has the view; an open view stays.
      const shown =
        !spec.needsProject ||
        project !== undefined ||
        each.getAttribute('aria-pressed') === 'true';
      adopt(spec, each, shown, project);
      buttons.set(spec.id, each);
      if (shown) shownIds.push(spec.id);
    }
    placed = {
      project,
      ordered: orderViews(shownIds, project?.sidebar?.views ?? []),
    };
    return buttons;
  }

  function render(): void {
    if (holding()) return;
    const project = options.project();
    const buttons = adoptAll(project);
    const { bar, more: rest } = splitBar(placed.ordered);
    const pick = (ids: readonly string[]) =>
      ids.flatMap((id) => buttons.get(id) ?? []);
    const away = pick(
      [...buttons.keys()].filter((id) => !placed.ordered.includes(id)),
    );
    const strays = strayRows(root, [moreButton, ...buttons.values()]);
    root.dataset['tiles'] = String(project?.sidebar?.tiles ?? false);
    place(
      [
        ...pick(bar),
        ...(rest.length > 0 ? [moreButton] : []),
        ...away,
        ...strays,
      ],
      pick(rest),
    );
    moreButton.hidden = rest.length === 0;
    if (moreButton.hidden) toolMenu.close(false);
    settle();
  }

  /** Puts the buttons in order, keeping the keyboard where it was. */
  function place(wanted: HTMLElement[], behind: HTMLElement[]): void {
    // Only touch the page when something moved: a moved button loses focus.
    if (inOrder(root, wanted) && inOrder(more, behind)) return;
    const focused = document.activeElement;
    root.replaceChildren(...wanted);
    more.replaceChildren(...behind);
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus();
  }

  /** One tab stop on the bar, as a toolbar has: the last used button. */
  function settle(): void {
    const stops = barStops(dom);
    const last =
      rover === undefined
        ? undefined
        : stops.find((each) => each.dataset['tool'] === rover);
    const current =
      last ??
      stops.find((each) => each.getAttribute('aria-pressed') === 'true') ??
      stops[0];
    for (const each of [...root.children, ...more.children])
      if (each instanceof HTMLButtonElement)
        each.tabIndex = each === current ? 0 : -1;
    updateMore();
  }

  const updateMore = () => showMore(dom, moreBadge);
  const drag = createToolDrag(dom, {
    menu: toolMenu,
    placed: () => placed,
    saveOrder: options.saveOrder,
    redraw: render,
  });
  holding = drag.hold;
  watchToolKeys(dom, {
    menu: toolMenu,
    placed: () => placed,
    saveOrder: options.saveOrder,
    focused(id) {
      rover = id;
      settle();
      // ⋯ takes the tab stop while it has the keys.
      if (document.activeElement === moreButton)
        for (const each of barStops(dom))
          each.tabIndex = each === moreButton ? 0 : -1;
    },
  });

  watchBar(dom, { updateMore, settle, render });

  return { render };
}
