import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { agentRuns } from '../db/schema.ts';
import { queuedRunPictures } from '../db/run-pictures-schema.ts';
import { migrationsBefore } from '../test-migrations.ts';

it('upgrades a database saved before queued pictures and keeps its runs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'queued-pictures-'));
  const path = join(dir, 'workspace.sqlite');
  const old = openDatabase(path, {
    migrationsFolder: migrationsBefore(dir, '0130_high_wasp'),
  });
  try {
    old.db.$client
      .prepare(
        `INSERT INTO agent_runs (id, folder, title, permission_mode, status, created_at, updated_at)
         VALUES ('r1', '/tmp', 'Old run', 'ask', 'done', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      )
      .run();
    expect(
      old.db.$client
        .prepare(
          `SELECT name FROM sqlite_master WHERE name = 'queued_run_pictures'`,
        )
        .get(),
    ).toBeUndefined();
    old.close();
    const upgraded = openDatabase(path);
    try {
      expect(upgraded.db.select().from(queuedRunPictures).all()).toEqual([]);
      expect(upgraded.db.select().from(agentRuns).all()).toHaveLength(1);
      upgraded.db
        .insert(queuedRunPictures)
        .values({ runId: 'r1', pictures: '[]' })
        .run();
      // Deleting the run takes its pictures with it.
      upgraded.db.$client
        .prepare(`DELETE FROM agent_runs WHERE id = 'r1'`)
        .run();
      expect(upgraded.db.select().from(queuedRunPictures).all()).toEqual([]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
