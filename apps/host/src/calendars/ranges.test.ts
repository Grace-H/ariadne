import { afterEach, beforeEach, expect, it } from 'vitest';
import { typicalMsAsync } from '../../../../test-fixtures/timing.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { parseCalendar, shiftDay } from './ics.ts';
import { CalendarStore } from './store.ts';

let opened: OpenedDatabase;
let store: CalendarStore;
let id: string;
beforeEach(() => {
  opened = openDatabase(':memory:');
  store = new CalendarStore(opened.db, () => new Date('2026-12-01'));
  id = store.add('https://example.com/work').id;
});
afterEach(() => opened.close());

const feed = (extra: string[] = []) =>
  parseCalendar(
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:daily',
      'SUMMARY:Daily',
      'DTSTART:19000101T090000Z',
      'DURATION:PT1H',
      'RRULE:FREQ=DAILY',
      'END:VEVENT',
      ...extra,
      'END:VCALENDAR',
    ].join('\r\n'),
    { from: new Date('2026-09-01'), to: new Date('2027-12-01') },
    'defer',
  );

function occurrences() {
  return opened.db.$client
    .prepare(
      'SELECT start FROM calendar_events WHERE series_id IS NOT NULL ORDER BY start',
    )
    .all();
}

it('expands only requested dates, including moved exceptions, and reuses them offline', async () => {
  store.saveFetch(
    id,
    await feed([
      'BEGIN:VEVENT',
      'UID:daily',
      'RECURRENCE-ID:20260903T090000Z',
      'DTSTART:20261202T130000Z',
      'SUMMARY:Moved',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:daily',
      'RECURRENCE-ID:20261202T090000Z',
      'DTSTART:20261202T090000Z',
      'STATUS:CANCELLED',
      'END:VEVENT',
    ]),
  );
  expect(occurrences()).toEqual([]);
  const week = await store.events('2026-12-01', '2026-12-08');
  expect(week).toHaveLength(7);
  expect(week[1]).toMatchObject({
    title: 'Moved',
    start: '2026-12-02T13:00:00.000Z',
  });
  expect(occurrences()).toHaveLength(7);
  const reopened = new CalendarStore(opened.db);
  const writes = () =>
    opened.db.$client.prepare('SELECT total_changes()').get();
  const before = writes();
  expect(await reopened.events('2026-12-02', '2026-12-04')).toEqual(
    week.slice(1, 3),
  );
  expect(writes()).toEqual(before);
  expect(await reopened.events('2026-12-05', '2026-12-10')).toHaveLength(5);
  expect(occurrences()).toHaveLength(9);
  store.saveFetch(id, await feed());
  expect(await store.details(id, week[0]!.id)).toMatchObject({
    title: 'Daily',
  });
  expect((await store.events('2026-12-02', '2026-12-03'))[0]?.title).toBe(
    'Daily',
  );
});

it('opens a moved meeting by its original ID before loading any dates', async () => {
  store.saveFetch(
    id,
    await feed([
      'BEGIN:VEVENT',
      'UID:daily',
      'RECURRENCE-ID:20260903T090000Z',
      'DTSTART:20261202T130000Z',
      'SUMMARY:Moved',
      'END:VEVENT',
    ]),
  );
  expect(await store.details(id, 'daily/2026-09-03T09:00:00Z')).toMatchObject({
    title: 'Moved',
  });
});

it('makes room for a new week when the occurrence cache fills', async () => {
  store.saveFetch(id, await feed());
  await store.events('2026-12-01', '2026-12-02');
  opened.db.$client
    .prepare(
      `WITH RECURSIVE seq(i) AS (
    SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<19999
  ) INSERT INTO calendar_events(calendar_id,id,series_id,title,location,all_day,start,end)
    SELECT ?,i,'busy','Meeting','',1,'2026-12-01','2026-12-02' FROM seq`,
    )
    .run(id);
  expect(await store.events('2026-12-02', '2026-12-09')).toHaveLength(7);
  expect(occurrences()).toHaveLength(7);
  expect(await store.events('2026-12-01', '2026-12-02')).toHaveLength(1);
});

it('finds an old hourly series, an overnight meeting and an all-day repeat at the boundary', async () => {
  store.saveFetch(
    id,
    await feed([
      'BEGIN:VEVENT',
      'UID:hourly',
      'DTSTART:19900101T000000Z',
      'RRULE:FREQ=HOURLY',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:night',
      'DTSTART:20261130T230000Z',
      'DURATION:PT2H',
      'RRULE:FREQ=WEEKLY',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:day',
      'DTSTART;VALUE=DATE:20261130',
      'RRULE:FREQ=DAILY',
      'END:VEVENT',
    ]),
  );
  const events = await store.events('2026-12-01', '2026-12-02');
  expect(events).toHaveLength(27);
  expect(events[0]?.start).toBe('2026-11-30T23:00:00.000Z');
  expect(events[1]?.start).toBe('2026-12-01');
  expect(occurrences()).toHaveLength(27);
});

it('drops an expansion overtaken by a refresh and covers the replacement feed', async () => {
  store.saveFetch(id, await feed());
  const pending = store.events('2026-12-01', '2026-12-08');
  store.saveFetch(id, { name: null, events: [] });
  expect(await pending).toEqual([]);
  expect(occurrences()).toEqual([]);
});

it('bounds cached days by the offline window even across many requests', async () => {
  store.saveFetch(id, await feed());
  for (let i = 0; i < 12; i++) {
    const first = shiftDay('2026-01-01', i * 90);
    await store.events(first, shiftDay(first, 90));
  }
  expect(occurrences()).toHaveLength(456);
  store.remove(id);
  expect(occurrences()).toHaveLength(0);
});

it.each([
  ['week', '2026-12-08', 1250 + 7],
  ['month', '2027-01-01', 5000 + 31],
] as const)(
  'opens a %s with 5,000 events and a century of daily meetings within the 300 ms view budget',
  async (_, until, total) => {
    const parsed = await feed();
    for (let i = 0; i < 5000; i++) {
      const day = shiftDay('2026-12-01', Math.floor(i / 1250) * 7 + (i % 7));
      parsed.events.push({
        id: String(i),
        title: 'Planning',
        start: day + 'T10:00:00.000Z',
        end: day + 'T11:00:00.000Z',
        allDay: false,
        location: 'Studio',
        description: '',
        organizer: '',
        callUrl: null,
        attendees: [],
        declinedBy: [],
      });
    }
    store.saveFetch(id, parsed);
    // Roll back only the expansion between samples. Seeding the feed happens
    // on sync, outside the view budget.
    opened.db.$client.exec('SAVEPOINT cold');
    const ms = await typicalMsAsync(async () => {
      opened.db.$client.exec('ROLLBACK TO cold');
      const events = await new CalendarStore(opened.db).events(
        '2026-12-01',
        until,
      );
      expect(events).toHaveLength(total);
    });
    expect(ms).toBeLessThan(300);
  },
);

it('reopens a saved occurrence by every shape of recurrence ID', async () => {
  const rule = (uid: string, start: string) => [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `SUMMARY:${uid}`,
    start,
    'RRULE:FREQ=DAILY',
    'END:VEVENT',
  ];
  store.saveFetch(
    id,
    await parseCalendar(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        ...rule('utc', 'DTSTART:20260101T140000Z'),
        ...rule('floating', 'DTSTART:20260101T140000'),
        ...rule('allday', 'DTSTART;VALUE=DATE:20260101'),
        ...rule('zoned', 'DTSTART;TZID=Europe/Brussels:20260101T140000'),
        'END:VCALENDAR',
      ].join('\r\n'),
      { from: new Date('2026-09-01'), to: new Date('2027-12-01') },
      'defer',
    ),
  );
  const ids = (await store.events('2026-12-11', '2026-12-12')).map(
    (event) => event.id,
  );
  expect(ids).toHaveLength(4);
  for (const eventId of ids) {
    // As if the cache had been evicted since the link was saved.
    opened.db.$client.exec(
      "DELETE FROM calendar_events WHERE series_id IS NOT NULL; UPDATE calendar_series SET covered = '[]'",
    );
    expect(store.event(id, eventId)).toBeUndefined();
    await store.ensureEvent(id, eventId);
    expect(store.event(id, eventId), eventId).toBeDefined();
  }
  // A repeated occurrence's `#2` suffix still names its day.
  opened.db.$client.exec("UPDATE calendar_series SET covered = '[]'");
  await store.ensureEvent(id, 'utc/2026-12-11T14:00:00Z#2');
  const row = opened.db.$client
    .prepare('SELECT covered FROM calendar_series')
    .get() as { covered: string };
  expect(JSON.parse(row.covered)).toContain('2026-12-11');
});

it.each([
  ['a weekly rule on three weekdays', 'FREQ=WEEKLY;BYDAY=MO,WE,FR', 7],
  ['a monthly rule on the first', 'FREQ=MONTHLY;BYMONTHDAY=1', 1],
  ['a rule on weekdays only', 'FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR', 5],
])(
  'opens a week of %s anchored in 1900 within the 300 ms view budget',
  async (_, rrule, perWeek) => {
    const parsed = await parseCalendar(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'UID:old',
        'SUMMARY:Old rule',
        'DTSTART:19000101T090000Z',
        'DURATION:PT1H',
        `RRULE:${rrule}`,
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
      { from: new Date('2026-09-01'), to: new Date('2027-12-01') },
      'defer',
    );
    store.saveFetch(id, parsed);
    opened.db.$client.exec('SAVEPOINT cold');
    let found = 0;
    const ms = await typicalMsAsync(async () => {
      opened.db.$client.exec('ROLLBACK TO cold');
      found = (
        await new CalendarStore(opened.db).events('2026-12-07', '2026-12-14')
      ).length;
    });
    // The monthly rule falls in at most one of the seven days.
    expect(found).toBeLessThanOrEqual(perWeek);
    expect(found).toBeGreaterThanOrEqual(rrule.includes('MONTHLY') ? 0 : 3);
    expect(ms).toBeLessThan(300);
  },
);

it('keeps the phase of a fortnightly weekday rule anchored in 1900', async () => {
  store.saveFetch(
    id,
    await parseCalendar(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'UID:fortnight',
        'SUMMARY:Fortnight',
        // A Monday.
        'DTSTART:19000101T090000Z',
        'DURATION:PT1H',
        'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n'),
      { from: new Date('2026-09-01'), to: new Date('2027-12-01') },
      'defer',
    ),
  );
  // Weeks since the anchor decide which weeks count, so work it out apart.
  const weeks = (monday: string) =>
    (Date.parse(monday) - Date.parse('1900-01-01')) / (7 * 86_400_000);
  const first = weeks('2026-12-07') % 2 === 0 ? '2026-12-07' : '2026-12-14';
  const expected = [first, shiftDay(first, 2)];
  const found = await store.events('2026-12-07', '2026-12-21');
  expect(found.map((event) => event.start.slice(0, 10))).toEqual(expected);
});
