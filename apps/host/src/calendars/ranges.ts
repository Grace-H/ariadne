import { and, count, eq, isNotNull } from 'drizzle-orm';
import { calendarEvents, calendarSeries } from '../db/calendars-schema.ts';
import type { WorkspaceDb } from '../db/index.ts';
import {
  MAX_EVENTS,
  parseCalendar,
  shiftDay,
  type ParsedCalendar,
} from './ics.ts';

type Range = { first: string; until: string };
type Feed = Range & { calendarId: string; covered: string[] };

/** Rows per insert, under SQLite's limit on bound values. */
const INSERT_ROWS = 500;
/** Marks a span in `covered` whose expansion hit `MAX_EVENTS`. */
const CAPPED = '!';
/** The most capped spans remembered for one calendar, oldest dropped. */
const MAX_CAPPED = 32;

const cappedSpan = (first: string, until: string) =>
  `${CAPPED}${first}/${until}`;

/** Whether a span at least as wide as `first` to `until` already hit the cap:
 * asking again would walk the same rules and get the same truncated answer. */
function wasCapped(covered: string[], first: string, until: string): boolean {
  return covered.some((entry) => {
    if (!entry.startsWith(CAPPED)) return false;
    const [from = '', to = ''] = entry.slice(1).split('/');
    return first <= from && until >= to;
  });
}

/** The offline window bounds both the list of covered days and the rows.
 * A search without dates needs the entire window. */
function missing(feed: Feed, range: Partial<Range>): Range | undefined {
  const known = new Set(feed.covered);
  const first =
    range.first && range.first > feed.first ? range.first : feed.first;
  const until =
    range.until && range.until < feed.until ? range.until : feed.until;
  if (wasCapped(feed.covered, first, until)) return undefined;
  for (let day = first; day < until; day = shiftDay(day, 1)) {
    if (!known.has(day)) return { first, until };
  }
  return undefined;
}

/** One expansion at a time. Recheck after each yield so a refresh or
 * removal can never put occurrences from an old feed back in the index. */
export class CalendarRanges {
  readonly #db: WorkspaceDb;
  #pending: Promise<void> | undefined;
  #revision = 0;
  #closed = false;
  /** The one span last found fully covered, so a 10-second alert tick
   * costs a string compare until a refresh or a new expansion. */
  #clean = '';
  constructor(db: WorkspaceDb) {
    this.#db = db;
  }

  changed(): void {
    this.#revision++;
    this.#clean = '';
  }

  load(range: Partial<Range>): Promise<void> | undefined {
    if (this.#closed) return undefined;
    // A failed load must not fail the callers queued behind it.
    if (this.#pending)
      return this.#pending.catch(() => undefined).then(() => this.load(range));
    const key = `${range.first ?? ''}/${range.until ?? ''}`;
    if (key === this.#clean) return undefined;
    const { calendarId, first, until, covered } = calendarSeries;
    const feeds = this.#db
      .select({ calendarId, first, until, covered })
      .from(calendarSeries)
      .all();
    const jobs = feeds.flatMap((feed) => {
      const span = missing(feed, range);
      return span ? [{ feed, span }] : [];
    });
    if (!jobs.length) {
      this.#clean = key;
      return undefined;
    }
    const revision = this.#revision;
    const work = async () => {
      for (const { feed, span } of jobs) {
        const row = this.#db
          .select({ source: calendarSeries.source })
          .from(calendarSeries)
          .where(eq(calendarId, feed.calendarId))
          .get();
        if (!row) continue;
        let parsed: ParsedCalendar;
        try {
          parsed = await parseCalendar(row.source, {
            days: true,
            from: new Date(span.first),
            to: new Date(span.until),
          });
        } catch (error) {
          // One broken feed must not hide the others; its days stay open.
          console.warn('[calendars] could not expand', feed.calendarId, error);
          continue;
        }
        if (revision !== this.#revision) return;
        this.#save(feed, span, parsed.events);
      }
    };
    this.#pending = work().finally(() => {
      this.#pending = undefined;
    });
    return this.#pending.then(() =>
      revision === this.#revision ? undefined : this.load(range),
    );
  }

  async close(): Promise<void> {
    this.#closed = true;
    await this.#pending;
  }

  #save(feed: Feed, span: Range, events: ParsedCalendar['events']): void {
    const id = feed.calendarId;
    this.#clean = '';
    this.#db.transaction((tx) => {
      let covered = feed.covered;
      const cached = and(
        eq(calendarEvents.calendarId, id),
        isNotNull(calendarEvents.seriesId),
      );
      const [cachedRows] = tx
        .select({ n: count() })
        .from(calendarEvents)
        .where(cached)
        .all();
      // A dense rule can fill the cache before the user turns the page.
      // Give the newly requested dates priority over older cached days.
      if ((cachedRows?.n ?? 0) + events.length > MAX_EVENTS) {
        tx.delete(calendarEvents).where(cached).run();
        covered = [];
      }
      const rows = events.map((e) => ({
        ...e,
        calendarId: id,
        seriesId: e.seriesId ?? '',
      }));
      for (let i = 0; i < rows.length; i += INSERT_ROWS) {
        tx.insert(calendarEvents)
          .values(rows.slice(i, i + INSERT_ROWS))
          .onConflictDoNothing()
          .run();
      }
      const next = new Set(covered);
      if (events.length >= MAX_EVENTS) {
        // The rules hold more than the cache keeps, so which days were fully
        // reached is unknown. Remember the span itself: the same or a wider
        // request would repeat this walk for the same rows. Narrower ones
        // still run and cover their own days.
        next.add(cappedSpan(span.first, span.until));
        const capped = [...next].filter((e) => e.startsWith(CAPPED));
        for (const old of capped.slice(0, -MAX_CAPPED)) next.delete(old);
      } else {
        for (let day = span.first; day < span.until; day = shiftDay(day, 1))
          next.add(day);
      }
      tx.update(calendarSeries)
        .set({ covered: [...next] })
        .where(eq(calendarSeries.calendarId, id))
        .run();
    });
  }
}
