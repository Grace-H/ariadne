import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { migrationsBefore } from '../test-migrations.ts';
import { parseCalendar } from './ics.ts';
import { CalendarStore } from './store.ts';

it('keeps a calendar saved before lazy expansion and switches it on the next sync', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'calendar-ranges-'));
  const path = join(dir, 'workspace.sqlite');
  const old = openDatabase(path, {
    migrationsFolder: migrationsBefore(dir, '0129_steady_madame_masque'),
  });
  const id = 'c0a1b2c3-d4e5-4f60-8a7b-9c0d1e2f3a4b';
  try {
    old.db.$client
      .prepare(
        `INSERT INTO calendars (id, url, name, color, shown, created_at)
         VALUES (?, '', 'Work', 'blue', 1, '2026-12-01T00:00:00.000Z')`,
      )
      .run(id);
    old.db.$client
      .prepare(
        `INSERT INTO calendar_events
         (calendar_id, id, series_id, title, location, all_day, start, end)
         VALUES (?, 'daily/2026-12-02', 'daily', 'Daily', '', 0,
                 '2026-12-02T09:00:00.000Z', '2026-12-02T10:00:00.000Z')`,
      )
      .run(id);
    old.close();
    const upgraded = openDatabase(path);
    try {
      const store = new CalendarStore(
        upgraded.db,
        () => new Date('2026-12-01'),
      );
      // No series row yet: the old expanded rows are all there is, and stay.
      const before = await store.events('2026-12-01', '2026-12-08');
      expect(before.map((event) => event.id)).toEqual(['daily/2026-12-02']);
      store.saveFetch(
        id,
        await parseCalendar(
          [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'BEGIN:VEVENT',
            'UID:daily',
            'SUMMARY:Daily',
            'DTSTART:20260101T090000Z',
            'DURATION:PT1H',
            'RRULE:FREQ=DAILY',
            'END:VEVENT',
            'END:VCALENDAR',
          ].join('\r\n'),
          { from: new Date('2026-09-01'), to: new Date('2027-12-01') },
          'defer',
        ),
      );
      // After the sync the series expands on demand.
      expect(await store.events('2026-12-01', '2026-12-04')).toHaveLength(3);
    } finally {
      upgraded.close();
    }
  } finally {
    old.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
