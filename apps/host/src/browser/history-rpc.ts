import {
  hasSpan,
  MAX_BOOKMARKS,
  type Bookmark,
  type RpcMethodName,
  type RpcParams,
  type SiteSuggestion,
} from '@ariadne/contracts';
import type { Connection, HostContext, HostFeature } from '../host-feature.ts';
import type { Ask } from '../confirmations/confirmations.ts';
import { Bookmarks } from './bookmarks.ts';
import { BrowserHistory, type VisitedSite } from './history.ts';
import { TopSites } from './top-sites.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

type SiteMethod = Extract<
  RpcMethodName,
  `browserHistory.${string}` | `bookmarks.${string}`
>;

/** The same stores and change events for the desktop, assistant and agents. */
export interface BrowserSites {
  history: BrowserHistory;
  bookmarks: Bookmarks;
  topSites: TopSites;
  /** Asks the user in the app before agents forget visits (#1614). */
  ask?: Ask;
  historyCleared(): void;
  hide(url: string, origin?: Connection): boolean;
  restore(urls: string[] | undefined, origin?: Connection): number;
}

/** The browser's history and bookmarks, kept in the workspace. */
export function browserHistoryFeature(
  { db, clients }: Pick<HostContext, 'db' | 'clients'>,
  ask?: Ask,
): HostFeature<SiteMethod> & {
  agentTools: { browserSites: BrowserSites };
} {
  const history = new BrowserHistory(db);
  const bookmarks = new Bookmarks(db);
  const topSites = new TopSites(db, bookmarks);
  // Visits that aged out while the host was stopped go now, not at the next visit.
  if (history.prune() > 0) topSites.forgetUnvisited();
  /** When orphaned icons and removed sites were last forgotten (`forgetUnvisited`). */
  let forgotAt = 0;
  /** Tells the other connections the tiles changed; the asking one knows. */
  const tilesChanged = (origin: Connection | undefined) =>
    clients.broadcast(
      { type: 'event', event: 'topSites.changed', data: {} },
      (connection) => connection !== origin,
    );
  bookmarks.onChange((origin) =>
    clients.broadcast(
      { type: 'event', event: 'bookmarks.changed', data: {} },
      (connection) => connection !== origin,
    ),
  );
  const browserSites: BrowserSites = {
    history,
    bookmarks,
    topSites,
    ...(ask ? { ask } : {}),
    historyCleared() {
      topSites.forgetUnvisited();
      tilesChanged(undefined);
    },
    hide(url, origin) {
      const removed = topSites.remove(url);
      if (removed) tilesChanged(origin);
      return removed;
    },
    restore(urls, origin) {
      const restored = topSites.restore(urls);
      if (restored > 0) tilesChanged(origin);
      return restored;
    },
  };
  return {
    agentTools: { browserSites },
    handlers: {
      'browserHistory.record': (seen) => {
        const recorded = history.record(seen);
        // Visits age out as new ones come: once a day, so do their sites' icons.
        if (Date.now() - forgotAt > DAY_MS) {
          forgotAt = Date.now();
          topSites.forgetUnvisited();
        }
        return { recorded };
      },
      'browserHistory.list': ({ profile, query, limit }) =>
        history.list(profile, query, limit),
      'browserHistory.clear': ({ profile, range }) => {
        const removed = history.clear(profile, range);
        browserSites.historyCleared();
        return { removed };
      },
      'browserHistory.keepProfiles': ({ profiles }) => {
        const removed = history.keepProfiles(profiles);
        if (removed > 0) browserSites.historyCleared();
        return { removed };
      },
      'browserHistory.newTab': ({ profile, closedOrigins }) =>
        topSites.newTab(profile, closedOrigins),
      'browserHistory.removeTopSite': ({ url }, connection) => ({
        removed: browserSites.hide(url, connection),
      }),
      'browserHistory.restoreTopSites': ({ urls }, connection) => ({
        restored: browserSites.restore(urls, connection),
      }),
      'browserHistory.recordIcon': ({ url, icon }) => ({
        recorded: topSites.recordIcon(url, icon),
      }),
      'browserHistory.suggest': (params) => suggestSites(browserSites, params),
      'bookmarks.list': ({ query }) => bookmarks.matching(query, MAX_BOOKMARKS),
      'bookmarks.add': ({ url, title }, connection) =>
        bookmarks.add(url, title, connection),
      'bookmarks.import': ({ bookmarks: found }) => bookmarks.import(found),
      'bookmarks.remove': ({ url }, connection) => ({
        removed: bookmarks.remove(url, connection),
      }),
    },
  };
}

/**
 * Bookmarks, then pages in history, matching `params`, as
 * `browserHistory.suggest` answers and search lists sites.
 */
export function suggestSites(
  { bookmarks, history }: Pick<BrowserSites, 'bookmarks' | 'history'>,
  { query, profile, limit, ...span }: RpcParams<'browserHistory.suggest'>,
): SiteSuggestion[] {
  return suggestions(
    // No words and no span, no suggestions: not every bookmark.
    query.trim() || hasSpan(span) ? bookmarks.matching(query, limit, span) : [],
    // Bookmarked addresses may be among them: ask for enough.
    history.sites(query, profile, { limit: limit * 2, ...span }),
    limit,
  );
}

/**
 * Bookmarks first, then pages from history that are not bookmarked, at
 * most `limit`. A bookmark visited before carries where and when.
 */
export function suggestions(
  marked: readonly Bookmark[],
  visited: readonly VisitedSite[],
  limit: number,
): SiteSuggestion[] {
  const byUrl = new Map(visited.map((site) => [site.url, site]));
  const fromBookmarks = marked.map((bookmark): SiteSuggestion => {
    const site = byUrl.get(bookmark.url);
    return {
      url: bookmark.url,
      title: bookmark.title,
      bookmarked: true,
      ...(site ? { profile: site.profile, visitedAt: site.visitedAt } : {}),
    };
  });
  const bookmarked = new Set(marked.map((bookmark) => bookmark.url));
  const fromHistory = visited
    .filter((site) => !bookmarked.has(site.url))
    .map((site): SiteSuggestion => ({ ...site, bookmarked: false }));
  return [...fromBookmarks, ...fromHistory].slice(0, limit);
}
