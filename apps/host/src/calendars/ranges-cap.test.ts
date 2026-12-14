import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { MAX_EVENTS } from './ics.ts';
import * as ics from './ics.ts';
import { CalendarStore } from './store.ts';

vi.mock('./ics.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ics.ts')>();
  return { ...actual, parseCalendar: vi.fn(actual.parseCalendar) };
});

let opened: OpenedDatabase;
let store: CalendarStore;
beforeEach(() => {
  opened = openDatabase(':memory:');
  store = new CalendarStore(opened.db, () => new Date('2026-12-01'));
});
afterEach(() => opened.close());

const feed = (rule: string, uid = 'rule') =>
  ics.parseCalendar(
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `SUMMARY:${uid}`,
      'DTSTART:20260101T000000Z',
      'DURATION:PT1M',
      `RRULE:${rule}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'),
    { from: new Date('2026-09-01'), to: new Date('2027-12-01') },
    'defer',
  );

const parses = () => vi.mocked(ics.parseCalendar).mock.calls.length;

it('walks a dense feed once, then answers the same dates from what it kept', async () => {
  const id = store.add('https://example.com/dense').id;
  store.saveFetch(id, await feed('FREQ=MINUTELY'));
  const before = parses();
  // Two months of every minute is far over the cache.
  const first = await store.events('2026-12-01', '2027-02-01');
  expect(first).toHaveLength(MAX_EVENTS);
  expect(parses()).toBe(before + 1);
  for (let i = 0; i < 3; i++) await store.events('2026-12-01', '2027-02-01');
  // A wider ask is capped as well, so it does not walk the rules again.
  await store.events('2026-11-01', '2027-03-01');
  expect(parses()).toBe(before + 1);
  // A narrower ask still gets its own days.
  const day = await store.events('2026-12-01', '2026-12-02');
  expect(day.length).toBeGreaterThanOrEqual(1440);
  expect(day.length).toBeLessThan(1500);
  expect(parses()).toBe(before + 2);
});

it('keeps answering for the other calendars when one feed cannot be read', async () => {
  const good = store.add('https://example.com/good').id;
  const bad = store.add('https://example.com/bad').id;
  store.saveFetch(good, await feed('FREQ=DAILY', 'good'));
  store.saveFetch(bad, await feed('FREQ=DAILY', 'bad'));
  opened.db.$client
    .prepare(
      "UPDATE calendar_series SET source = 'garbage' WHERE calendar_id = ?",
    )
    .run(bad);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    const events = await store.events('2026-12-01', '2026-12-04');
    expect(events.map((event) => event.calendarId)).toEqual([good, good, good]);
    // The next call asks again rather than caching the failure as covered.
    await store.events('2026-12-01', '2026-12-04');
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    warn.mockRestore();
  }
});
