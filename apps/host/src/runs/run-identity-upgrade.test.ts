import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { agentRuns } from '../db/schema.ts';
import { runSchedules } from '../db/schedules-schema.ts';
import { migrationsBefore } from '../test-migrations.ts';
import { shownIdentity } from './records/records.ts';

it('upgrades a database saved before a run or schedule could choose its identity, and they keep working as their project', () => {
  const dir = mkdtempSync(join(tmpdir(), 'run-identity-'));
  const path = join(dir, 'workspace.sqlite');
  const old = openDatabase(path, {
    migrationsFolder: migrationsBefore(dir, '0153_run_identity'),
  });
  try {
    old.db.$client.pragma('foreign_keys = OFF');
    old.db.$client
      .prepare(
        `INSERT INTO agent_runs (id, folder, title, permission_mode, status, identity_id, identity_name, created_at, updated_at)
         VALUES ('r1', '/tmp', 'Old run', 'ask', 'done', 'i1', 'Work', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      )
      .run();
    old.db.$client
      .prepare(
        `INSERT INTO run_schedules (id, project_id, prompt, harness, permission_mode, queue, repeat, time, created_at, updated_at)
         VALUES ('s1', 'p1', 'Weekly', 'claude', 'ask', 0, 'daily', '09:00', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      )
      .run();
    old.close();
    const upgraded = openDatabase(path);
    try {
      const [run] = upgraded.db.select().from(agentRuns).all();
      expect(run?.chosenIdentityId).toBeNull();
      // Its identity is the one it started with, not a chosen one.
      expect(shownIdentity(run!)).toEqual({ id: 'i1', name: 'Work' });
      const [schedule] = upgraded.db.select().from(runSchedules).all();
      expect(schedule?.identityId).toBeNull();
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
