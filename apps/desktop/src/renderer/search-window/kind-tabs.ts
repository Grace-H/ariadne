import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import { createMenuButton, type MenuChoice } from '../menu-button.ts';
import { didAction } from '../tips/actions.ts';
import {
  countText,
  KIND_TABS,
  type KindTab,
  type KindTabSpec,
} from './kinds.ts';

/** A window this narrow (760 px) keeps All and three kinds in the row. */
const NARROW = '(max-width: 800px)';

const narrow = () => window.matchMedia(NARROW).matches;

/** Listed under More now: always, or while the window is narrow. */
const underMore = (spec: KindTabSpec) =>
  spec.more || (spec.moreWhenNarrow === true && narrow());

interface KindTabsState {
  active: KindTab;
  /** Each tab's count, once something was searched; none before typing. */
  counts: Partial<Record<KindTab, number>> | undefined;
  /** Commands after `>` have no kinds. */
  hidden: boolean;
}

export interface KindTabs {
  readonly element: HTMLElement;
  render(state: KindTabsState): void;
}

interface MoreChoice extends MenuChoice {
  tab: KindTab;
}

/**
 * The kind tabs under the search box (#1695): All, Pages, Tasks, Runs,
 * Chats, then More for Mail, Calendar, Files and Browser, each with its
 * count once something was searched. The box keeps the keyboard (Tab and
 * Shift+Tab move between them there), so a press never takes focus from
 * it, and closing More gives the keys back to the box.
 */
export function createKindTabs(options: {
  input: HTMLInputElement;
  pick(tab: KindTab): void;
}): KindTabs {
  const { input } = options;
  let state: KindTabsState = {
    active: 'all',
    counts: undefined,
    hidden: false,
  };
  const pick = (tab: KindTab) => {
    didAction('search-kind-clicked');
    options.pick(tab);
  };
  const counted = (spec: KindTabSpec) => {
    const count = state.counts?.[spec.tab];
    return count === undefined
      ? spec.label
      : `${spec.label} (${countText(count)})`;
  };

  const row = KIND_TABS.filter((spec) => !spec.more).map((spec) => {
    const tab = button('', () => pick(spec.tab), {
      className: 'palette-tab',
      tabIndex: -1,
    });
    tab.setAttribute('role', 'tab');
    tab.dataset['tab'] = spec.tab;
    if (spec.moreWhenNarrow) tab.dataset['moreWhenNarrow'] = 'true';
    tab.addEventListener('mousedown', (event) => event.preventDefault());
    const count = el('span', { className: 'palette-tab-count' });
    tab.append(
      ...(spec.icon ? [icon(spec.icon)] : []),
      el('span', { textContent: spec.label }),
      count,
    );
    return { spec, tab, count };
  });
  const tablist = el(
    'div',
    { className: 'palette-tablist' },
    ...row.map((each) => each.tab),
  );
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'Kinds');

  const more = el('button', {
    type: 'button',
    className: 'palette-tab palette-more',
  });
  more.tabIndex = -1;
  // Closing the menu gives the keys back to its button: they belong in the box.
  more.addEventListener('focus', () => {
    if (!menu.isOpen) input.focus();
  });
  const list = el('div', { className: 'menu' });
  list.hidden = true;
  const menu = createMenuButton<MoreChoice>({
    button: more,
    menu: list,
    label: 'More kinds',
    floating: true,
    choices: () =>
      KIND_TABS.filter(underMore).map((spec) => ({
        tab: spec.tab,
        label: counted(spec),
        checked: spec.tab === state.active,
      })),
    choose: (choice) => {
      pick(choice.tab);
      input.focus();
    },
  });
  const element = el('div', { className: 'palette-tabs' }, tablist, more, list);

  function render(next: KindTabsState): void {
    state = next;
    element.hidden = next.hidden;
    // Only words change, in place: the tab under the pointer stays.
    for (const { spec, tab, count } of row) {
      const total = next.counts?.[spec.tab];
      count.textContent = total === undefined ? '' : countText(total);
      tab.setAttribute('aria-selected', String(spec.tab === next.active));
    }
    const chosen = KIND_TABS.find((spec) => spec.tab === next.active);
    const moreOn = chosen !== undefined && underMore(chosen);
    const label = moreOn ? chosen.label : 'More';
    if (more.dataset['label'] !== label) {
      more.dataset['label'] = label;
      more.replaceChildren(
        ...(moreOn && chosen.icon ? [icon(chosen.icon)] : []),
        el('span', { textContent: label }),
        icon('chevronDown'),
      );
    }
    more.dataset['on'] = String(moreOn);
    more.setAttribute(
      'aria-label',
      moreOn ? `More kinds: ${chosen.label}` : 'More kinds',
    );
  }

  // Crossing the narrow width moves Chats in or out of More: relabel More.
  window.matchMedia(NARROW).addEventListener('change', () => render(state));

  return { element, render };
}
