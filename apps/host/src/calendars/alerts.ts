import {
  DEFAULT_MEETING_ALERT,
  snoozeTime,
  MEETING_ALERT_MINUTES,
  type RpcParams,
  MeetingAlertSetting,
  type CalendarEvent,
} from '@ariadne/contracts';
import { and, eq, gt, lt, lte, sql, isNull, or } from 'drizzle-orm';
import {
  calendarAlerts,
  calendarEvents,
  calendars,
} from '../db/calendars-schema.ts';
import type { WorkspaceDb } from '../db/index.ts';
import { RpcError } from '../rpc.ts';
import { mailAccounts } from '../db/mail-schema.ts';
import { workspaceMeta } from '../db/schema.ts';
import type { CalendarStore } from './store.ts';

/** Where the lead time is kept: minutes, or `off`. */
const SETTING_KEY = 'calendars.alertMinutes';

/**
 * How long after a meeting began its notification still comes, for an app
 * that was closed or asleep at the time: late, it still offers Join.
 */
const LATE_ALERT_MS = 10 * 60_000;

/** How long handed-out notifications are remembered after their start. */
const KEEP_MS = 2 * 86_400_000;

/** A plain email address, as feeds name a calendar after its owner. */
const ADDRESS = /^[^\s@]+@[^\s@]+$/;

/**
 * `name` as an address, lower case, or undefined when it is none. Google
 * names a person's own calendar after its owner, so a decline by that
 * address on that calendar is the owner's; a colleague's calendar names
 * the colleague, whose declines say nothing about the user's meetings.
 */
function addressOf(name: string | null): string | undefined {
  const text = (name ?? '').trim().toLowerCase();
  return ADDRESS.test(text) ? text : undefined;
}

/**
 * Meeting notifications: the lead time the user picked, and which timed
 * meetings are due a notification now. Each event occurrence is handed out
 * once per start (`calendar_alerts`), so a restart never repeats one and a
 * moved meeting notifies again.
 */
export class MeetingAlerts {
  readonly #db: WorkspaceDb;
  readonly #store: Pick<CalendarStore, 'event'>;

  constructor(db: WorkspaceDb, store: Pick<CalendarStore, 'event'>) {
    this.#db = db;
    this.#store = store;
  }

  /** Minutes before each meeting, or null when notifications are off. */
  minutes(): MeetingAlertSetting {
    const value = this.#db
      .select({ value: workspaceMeta.value })
      .from(workspaceMeta)
      .where(eq(workspaceMeta.key, SETTING_KEY))
      .all()[0]?.value;
    if (value === undefined) return DEFAULT_MEETING_ALERT;
    if (value === 'off') return null;
    const parsed = MeetingAlertSetting.safeParse(Number(value));
    return parsed.success ? parsed.data : DEFAULT_MEETING_ALERT;
  }

  setMinutes(minutes: MeetingAlertSetting): MeetingAlertSetting {
    const value = minutes === null ? 'off' : String(minutes);
    this.#db
      .insert(workspaceMeta)
      .values({ key: SETTING_KEY, value })
      .onConflictDoUpdate({ target: workspaceMeta.key, set: { value } })
      .run();
    return minutes;
  }

  /** Only a delivered occurrence can be put back on the clock. */
  snooze(
    { calendarId, eventId, start, until }: RpcParams<'calendars.snoozeAlert'>,
    now: Date,
  ): null {
    const event = this.#store.event(calendarId, eventId);
    const wake = snoozeTime(until, start, now);
    if (event?.start !== start)
      throw new RpcError('bad_request', 'This meeting moved or was removed.');
    if (wake <= now.getTime() || wake >= Date.parse(event.end))
      throw new RpcError(
        'bad_request',
        'The snooze time has passed or is after the meeting ends.',
      );
    const result = this.#db
      .update(calendarAlerts)
      .set({ snoozedUntil: new Date(wake).toISOString() })
      .where(
        and(
          eq(calendarAlerts.calendarId, calendarId),
          eq(calendarAlerts.eventId, eventId),
          eq(calendarAlerts.start, start),
        ),
      )
      .run();
    if (!result.changes)
      throw new RpcError('bad_request', 'There is no notification to snooze.');
    return null;
  }

  /** Whether a meeting's notification is due and not yet handed out. */
  hasDue(now: Date): boolean {
    return this.#due(now, 1).length > 0;
  }

  /**
   * Hands out the meetings due a notification now, marking each as done,
   * declined ones too (they are left out of the answer). Forgets those
   * handed out long ago.
   */
  take(now: Date): CalendarEvent[] {
    return this.#db.transaction(() => {
      const due = this.#due(now);
      if (due.length > 0)
        this.#db
          .insert(calendarAlerts)
          .values(
            due.map(({ calendarId, id, start }) => ({
              calendarId,
              eventId: id,
              start,
            })),
          )
          .onConflictDoUpdate({
            target: [
              calendarAlerts.calendarId,
              calendarAlerts.eventId,
              calendarAlerts.start,
            ],
            set: { snoozedUntil: null },
          })
          .run();
      this.#db
        .delete(calendarAlerts)
        .where(
          lt(
            calendarAlerts.start,
            new Date(now.getTime() - KEEP_MS).toISOString(),
          ),
        )
        .run();
      const own = this.#mailAddresses();
      const declined = ({ declinedBy, feedName }: (typeof due)[number]) =>
        declinedBy.some(
          (address) => own.has(address) || address === addressOf(feedName),
        );
      return due
        .filter((event) => !declined(event))
        .flatMap(
          ({ calendarId, id }) => this.#store.event(calendarId, id) ?? [],
        );
    });
  }

  /**
   * Timed events on shown calendars starting within the lead time, or
   * begun less than `LATE_ALERT_MS` ago and not over, that no notification
   * was handed out for at this start. A snoozed alert instead follows its
   * own due time, with the same grace period after waking from sleep.
   * Turning notifications off, for the calendar or for all, also drops an
   * alert already snoozed: Off silences the meeting, not just new alerts.
   */
  #due(now: Date, limit = 100) {
    const minutes = sql`coalesce(${calendars.alertMinutes}, ${this.minutes() ?? -1})`;
    const at = now.getTime();
    const iso = (ms: number) => new Date(ms).toISOString();
    return this.#db
      .select({
        calendarId: calendarEvents.calendarId,
        id: calendarEvents.id,
        start: calendarEvents.start,
        declinedBy: calendarEvents.declinedBy,
        feedName: calendars.feedName,
      })
      .from(calendarEvents)
      .innerJoin(calendars, eq(calendars.id, calendarEvents.calendarId))
      .leftJoin(
        calendarAlerts,
        and(
          eq(calendarAlerts.calendarId, calendarEvents.calendarId),
          eq(calendarAlerts.eventId, calendarEvents.id),
          eq(calendarAlerts.start, calendarEvents.start),
        ),
      )
      .where(
        and(
          eq(calendars.shown, true),
          eq(calendarEvents.allDay, false),
          gt(calendarEvents.start, iso(at - KEEP_MS)),
          lte(
            calendarEvents.start,
            iso(at + Math.max(...MEETING_ALERT_MINUTES) * 60_000),
          ),
          gt(calendarEvents.end, iso(at)),
          sql`${minutes} >= 0`,
          or(
            and(
              isNull(calendarAlerts.eventId),
              gt(calendarEvents.start, iso(at - LATE_ALERT_MS)),
              sql`${calendarEvents.start} <= strftime('%Y-%m-%dT%H:%M:%fZ', ${iso(at)}, ${minutes} || ' minutes')`,
            ),
            and(
              lte(calendarAlerts.snoozedUntil, iso(at)),
              gt(calendarAlerts.snoozedUntil, iso(at - LATE_ALERT_MS)),
            ),
          ),
        ),
      )
      .orderBy(calendarEvents.start)
      .limit(limit)
      .all();
  }

  /** The mail account's address, the user's own on every calendar. */
  #mailAddresses(): Set<string> {
    return new Set(
      this.#db
        .select({ user: mailAccounts.user })
        .from(mailAccounts)
        .all()
        .map(({ user }) => addressOf(user))
        .filter((address) => address !== undefined),
    );
  }
}
