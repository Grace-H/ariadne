import type { HistoryRange } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { armOnce } from '../armed-button.ts';
import { button } from '../dom.ts';
import { createSiteMenu, type SiteMenu } from './site-menu.ts';

/** When a visit was, as a History row says it: the time, with the day unless today. */
function visitTime(iso: string, now: Date): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const day = (date: Date) => date.toDateString();
  if (day(at) === day(now)) return time;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (day(at) === day(yesterday)) return `Yesterday ${time}`;
  const date = at.toLocaleDateString([], { day: 'numeric', month: 'short' });
  return `${date} ${time}`;
}

interface MenuOptions {
  toggle: HTMLButtonElement;
  panel: HTMLElement;
  api: Pick<AriadneBridge, 'call'>;
  /** Opens a site in the active tab, or a new one. */
  open(url: string): void;
  onError(error: unknown): void;
}

const CLEARS: [HistoryRange, string][] = [
  ['hour', 'Last hour'],
  ['day', 'Last day'],
  ['all', 'All'],
];

/**
 * The History list: the pages one profile's tabs visited, newest first, to
 * search, open and clear.
 */
export function createHistoryMenu(
  options: MenuOptions & {
    /** The profile whose history shows: the active tab's. */
    profile(): { id: string; name: string | undefined };
    /** Says what was cleared, in the window's notice bar. */
    onNotice(text: string): void;
  },
): SiteMenu & {
  /** Follows the active profile: an open list moves to it, and Clear disarms. */
  sync(): void;
} {
  const { api, profile } = options;
  /** The profile the list on show was loaded for; Clear acts on this one. */
  let shown: { id: string; name: string | undefined } | undefined;
  const disarmers: (() => void)[] = [];
  const hint = Object.assign(document.createElement('span'), {
    className: 'browser-site-hint',
    textContent: 'Clear',
  });
  const menu = createSiteMenu({
    ...options,
    label: 'History',
    placeholder: 'Search history',
    empty: (query) =>
      query ? 'No visited page matches.' : 'Pages you visit show here.',
    load: async (query) => {
      const asked = profile();
      const visits = await api.call('browserHistory.list', {
        profile: asked.id,
        query,
      });
      // Only now do the rows, heading and Clear belong to this profile.
      shown = asked;
      hint.textContent = asked.name ? `Clear · ${asked.name}` : 'Clear';
      menu.setHeading(asked.name ? `History · ${asked.name}` : 'History');
      const now = new Date();
      return visits.map((visit) => ({
        url: visit.url,
        title: visit.title,
        note: visitTime(visit.visitedAt, now),
      }));
    },
  });
  for (const [range, text] of CLEARS) {
    const clear = button(text, () => undefined, { className: 'quiet small' });
    const what =
      range === 'all' ? 'all history' : `history of the ${text.toLowerCase()}`;
    clear.setAttribute('aria-label', `Clear ${what}`);
    const disarm = armOnce(clear, {
      armedText: `Clear ${text.toLowerCase()}?`,
      armedLabel: () =>
        `Confirm clearing ${what}${shown?.name ? ` of ${shown.name}` : ''}`,
      onConfirm: () => {
        // The profile changed since the list loaded (a shortcut switches tab
        // without closing it): show that one's history, clear nothing.
        const target = shown;
        if (target?.id !== profile().id) {
          sync();
          return;
        }
        api
          .call('browserHistory.clear', { profile: target.id, range })
          .then(({ removed }) => {
            options.onNotice(
              removed === 1 ? 'Cleared 1 visit' : `Cleared ${removed} visits`,
            );
            menu.refresh();
          }, options.onError);
      },
    });
    disarmers.push(disarm);
    menu.foot.append(clear);
  }
  menu.foot.prepend(hint);

  function sync(): void {
    if (options.panel.hidden || shown?.id === profile().id) return;
    for (const disarm of disarmers) disarm();
    menu.refresh();
  }
  return { ...menu, sync };
}

/** The Bookmarks list: every bookmarked site, newest first, to search, open and remove. */
export function createBookmarksMenu(
  options: MenuOptions & {
    /** Called after a bookmark was removed here. */
    onChange(): void;
  },
): SiteMenu {
  const { api } = options;
  return createSiteMenu({
    ...options,
    label: 'Bookmarks',
    placeholder: 'Search bookmarks',
    empty: (query) =>
      query
        ? 'No bookmark matches.'
        : 'Bookmark a page with the star in the address bar.',
    load: (query) => api.call('bookmarks.list', { query }),
    remove: {
      text: 'Remove',
      run: async ({ url }) => {
        await api.call('bookmarks.remove', { url });
        options.onChange();
      },
    },
  });
}
