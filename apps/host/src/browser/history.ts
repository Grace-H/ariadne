import {
  hasSpan,
  MAX_VISITS,
  type BrowserVisit,
  type HistoryRange,
  type SearchSpan,
} from '@ariadne/contracts';
import type { WorkspaceDb } from '../db/index.ts';
import { withSecureDelete } from '../db/secure-delete.ts';
import { scopeTerms } from '../search-scope.ts';
import { historyCutoff } from './retention.ts';
import { searchText, searchWords, wordTerms } from './site-words.ts';
import { siteSql } from './top-sites.ts';

/** A return to the same page within this time is the same visit. */
const VISIT_MERGE_MS = 30 * 60 * 1000;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** What a tab showed, as the desktop app tells it. */
export interface PageSeen {
  profile: string;
  url: string;
  title: string;
  /** A new page loaded; otherwise only its title changed. */
  navigated: boolean;
}

/** A page in history, once per address, for suggestions. */
export interface VisitedSite {
  url: string;
  title: string;
  /** The profile of the latest visit. */
  profile: string;
  visitedAt: string;
}

interface VisitRow {
  id: number;
  profile: string;
  url: string;
  title: string;
  visitedAt: string;
}

/**
 * Browsing history: the pages the user's own tabs showed, per browser
 * profile, kept for `HISTORY_DAYS` and at most `MAX_VISITS` visits.
 * Clearing zeroes what it deletes in the file, so a later backup copy
 * doesn't carry it along.
 */
export class BrowserHistory {
  readonly #db: WorkspaceDb;
  readonly #now: () => Date;

  constructor(db: WorkspaceDb, now: () => Date = () => new Date()) {
    this.#db = db;
    this.#now = now;
  }

  /**
   * Records what a tab shows: a new visit, or the latest one again when it
   * is recent. A title change only renames the latest recent visit.
   * Returns whether anything was stored.
   */
  record(seen: PageSeen): boolean {
    const sqlite = this.#db.$client;
    const now = this.#now();
    const latest = sqlite
      .prepare<[string, string], VisitRow>(
        `SELECT id, title, visited_at AS visitedAt FROM browser_visits
         WHERE profile = ? AND url = ? ORDER BY visited_at DESC, id DESC LIMIT 1`,
      )
      .get(seen.profile, seen.url);
    const recent =
      latest && now.getTime() - Date.parse(latest.visitedAt) < VISIT_MERGE_MS
        ? latest
        : undefined;
    if (!seen.navigated) {
      if (!recent || !seen.title || recent.title === seen.title) return false;
      sqlite
        .prepare(
          'UPDATE browser_visits SET title = ?, search_text = ? WHERE id = ?',
        )
        .run(seen.title, searchText(seen.title, seen.url), recent.id);
      return true;
    }
    const at = now.toISOString();
    if (recent) {
      const title = seen.title || recent.title;
      sqlite
        .prepare(
          'UPDATE browser_visits SET visited_at = ?, title = ?, search_text = ? WHERE id = ?',
        )
        .run(at, title, searchText(title, seen.url), recent.id);
      return true;
    }
    // A page that has not given its title yet keeps the one it had before.
    const title = seen.title || latest?.title || '';
    sqlite.transaction(() => {
      sqlite
        .prepare(
          'INSERT INTO browser_visits (profile, url, title, search_text, visited_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(seen.profile, seen.url, title, searchText(title, seen.url), at);
      this.#prune(now);
    })();
    return true;
  }

  /**
   * Drops visits older than `HISTORY_DAYS`, then the oldest past
   * `MAX_VISITS`, from the file, not only from view. Run at startup and
   * with each new visit; queries also skip expired visits in between.
   */
  prune(now: Date = this.#now()): number {
    return this.#db.$client.transaction(() => this.#prune(now))();
  }

  #prune(now: Date): number {
    const sqlite = this.#db.$client;
    const expired = sqlite
      .prepare('DELETE FROM browser_visits WHERE visited_at < ?')
      .run(historyCutoff(now)).changes;
    const extra = sqlite
      .prepare(
        `DELETE FROM browser_visits WHERE id IN (
           SELECT id FROM browser_visits
           ORDER BY visited_at DESC, id DESC LIMIT -1 OFFSET ?)`,
      )
      .run(MAX_VISITS).changes;
    return expired + extra;
  }

  /** A profile's visits, newest first, with every word of `query` if given. */
  list(
    profile: string,
    query: string,
    limit: number,
    span: SearchSpan = {},
  ): BrowserVisit[] {
    const words = searchWords(query);
    const inSpan = scopeTerms(span, { changed: 'visited_at' });
    return this.#db.$client
      .prepare<unknown[], VisitRow>(
        `SELECT id, profile, url, title, visited_at AS visitedAt
         FROM browser_visits WHERE profile = ? AND visited_at >= ?${wordTerms(words)} ${inSpan.sql}
         ORDER BY visited_at DESC, id DESC LIMIT ?`,
      )
      .all(
        profile,
        historyCutoff(this.#now()),
        ...words,
        ...inSpan.args,
        limit,
      );
  }

  /**
   * Pages with every word in their title or address, once per address,
   * the most visited first. Empty when no word was typed.
   */
  sites(
    query: string,
    profile: string | undefined,
    { limit, ...span }: SearchSpan & { limit: number },
  ) {
    const words = searchWords(query);
    // No words and no span, no sites: not the whole history.
    if (words.length === 0 && !hasSpan(span)) return [];
    const inProfile = profile === undefined ? '' : ' AND profile = ?';
    const inSpan = scopeTerms(span, { changed: 'visited_at' });
    // With words, the most visited first; a span alone lists the latest.
    const order = words.length
      ? 'COUNT(*) DESC, visitedAt DESC'
      : 'visitedAt DESC';
    // SQLite takes the other columns from the row with the latest time among
    // those that match, so a page renamed since may show an older title.
    return this.#db.$client
      .prepare<unknown[], VisitedSite>(
        `SELECT url, title, profile, MAX(visited_at) AS visitedAt
         FROM browser_visits
         WHERE visited_at >= ?${inProfile}${wordTerms(words)} ${inSpan.sql}
         GROUP BY url ORDER BY ${order} LIMIT ?`,
      )
      .all(
        historyCutoff(this.#now()),
        ...(profile === undefined ? [] : [profile]),
        ...words,
        ...inSpan.args,
        limit,
      );
  }

  /** Forgets a profile's visits from the last hour or day, or all of them. */
  clear(profile: string, range: HistoryRange): number {
    const span = range === 'hour' ? HOUR_MS : DAY_MS;
    const since =
      range === 'all'
        ? ''
        : new Date(this.#now().getTime() - span).toISOString();
    return this.#forget(profile, 'visited_at >= ?', since);
  }

  /** The address of visit `id` in `profile`, if it is there. */
  urlOf(profile: string, id: number): string | undefined {
    const row = this.#db.$client
      .prepare('SELECT url FROM browser_visits WHERE profile = ? AND id = ?')
      .get(profile, id) as { url: string } | undefined;
    return row?.url;
  }

  /** How many visits `remove` would forget. */
  count(profile: string, target: { id: number } | { site: string }): number {
    const [condition, value] =
      'id' in target
        ? (['id = ?', target.id] as const)
        : ([`${siteSql()} = ?`, target.site] as const);
    const row = this.#db.$client
      .prepare(
        `SELECT COUNT(*) AS n FROM browser_visits WHERE profile = ? AND ${condition}`,
      )
      .get(profile, value) as { n: number };
    return row.n;
  }

  /** Forgets just one visit or every visit to one exact origin in this profile. */
  remove(profile: string, target: { id: number } | { site: string }): number {
    return 'id' in target
      ? this.#forget(profile, 'id = ?', target.id)
      : this.#forget(profile, `${siteSql()} = ?`, target.site);
  }

  /**
   * Forgets the visits of every profile not in `keep`: profiles deleted
   * while the host could not be told. Returns how many visits went.
   */
  keepProfiles(keep: readonly string[]): number {
    if (keep.length === 0) return 0;
    const sqlite = this.#db.$client;
    const marks = keep.map(() => '?').join(', ');
    const removed = withSecureDelete(
      sqlite,
      () =>
        sqlite
          .prepare(`DELETE FROM browser_visits WHERE profile NOT IN (${marks})`)
          .run(...keep).changes,
    );
    sqlite.pragma('wal_checkpoint(PASSIVE)');
    return removed;
  }

  #forget(profile: string, condition: string, value: string | number): number {
    const sqlite = this.#db.$client;
    // Zero what is deleted, and write the WAL back, so the file keeps no copy.
    const removed = withSecureDelete(
      sqlite,
      () =>
        sqlite
          .prepare(
            `DELETE FROM browser_visits WHERE profile = ? AND ${condition}`,
          )
          .run(profile, value).changes,
    );
    sqlite.pragma('wal_checkpoint(PASSIVE)');
    return removed;
  }
}
