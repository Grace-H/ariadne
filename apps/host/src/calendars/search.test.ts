import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { migrationsBefore } from '../test-migrations.ts';
import { CalendarStore } from './store.ts';

it('indexes a saved calendar and groups its occurrences before the first sync', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'calendar-search-'));
  const path = join(dir, 'workspace.sqlite');
  const old = openDatabase(path, {
    migrationsFolder: migrationsBefore(dir, '0115_calendar_series'),
  });
  try {
    // The store reads columns added after this schema, so insert the row.
    const id = 'c0a1b2c3-d4e5-4f60-8a7b-9c0d1e2f3a4b';
    old.db.$client
      .prepare(
        `INSERT INTO calendars (id, url, name, color, shown, created_at)
         VALUES (?, '', '', 'blue', 1, ?)`,
      )
      .run(id, new Date().toISOString());
    const insert = old.db.$client.prepare(
      `INSERT INTO calendar_events
       (calendar_id, id, title, location, all_day, start, end)
       VALUES (?, ?, 'Review', 'Studio', ?, ?, ?)`,
    );
    for (const day of ['2026-12-14', '2026-12-15']) {
      const start = day + 'T09:00:00.000Z';
      const end = day + 'T10:00:00.000Z';
      insert.run(id, 'team/art/' + day, 1, day, '2026-12-16');
      insert.run(id, 'team/design/' + day + 'T09:00:00', 0, start, end);
      insert.run(id, 'team/ui/' + day + 'T09:00:00Z', 0, start, end);
    }
    insert.run(id, 'team/one', 1, '2026-12-17', '2026-12-18');
    insert.run(id, 'team/two', 1, '2026-12-18', '2026-12-19');
    old.close();
    const upgraded = openDatabase(path);
    try {
      const store = new CalendarStore(
        upgraded.db,
        () => new Date('2026-12-12'),
      );
      expect(store.get(id).alertMinutes).toBeUndefined();
      const hits = await store.search({ query: 'studio', limit: 10 });
      expect(hits.map((hit) => hit.id).sort()).toEqual([
        'team/art/2026-12-14',
        'team/design/2026-12-14T09:00:00',
        'team/one',
        'team/two',
        'team/ui/2026-12-14T09:00:00Z',
      ]);
    } finally {
      upgraded.close();
    }
  } finally {
    old.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
