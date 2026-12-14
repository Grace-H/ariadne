import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { migrationsBefore } from '../test-migrations.ts';
import { CalendarStore } from './store.ts';

it('upgrades a workspace from before per-calendar lead times and snoozing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'calendar-alerts-'));
  const path = join(dir, 'workspace.sqlite');
  const old = openDatabase(path, {
    migrationsFolder: migrationsBefore(dir, '0128_nebulous_otto_octavius'),
  });
  const id = 'c0a1b2c3-d4e5-4f60-8a7b-9c0d1e2f3a4b';
  try {
    old.db.$client
      .prepare(
        `INSERT INTO calendars (id, url, name, color, shown, created_at)
         VALUES (?, '', 'Work', 'blue', 1, '2026-12-12T00:00:00.000Z')`,
      )
      .run(id);
    old.db.$client
      .prepare(
        `INSERT INTO calendar_alerts (calendar_id, event_id, start)
         VALUES (?, 'a', '2026-12-14T09:00:00.000Z')`,
      )
      .run(id);
    old.close();
    const upgraded = openDatabase(path);
    try {
      // Existing rows follow the workspace and are not snoozed.
      expect(new CalendarStore(upgraded.db).get(id).alertMinutes).toBe(
        undefined,
      );
      expect(
        upgraded.db.$client
          .prepare(
            'SELECT snoozed_until, alert_minutes FROM calendar_alerts, calendars',
          )
          .get(),
      ).toEqual({ snoozed_until: null, alert_minutes: null });
    } finally {
      upgraded.close();
    }
  } finally {
    old.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
