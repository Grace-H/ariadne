import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { migrationsBefore } from '../test-migrations.ts';

const START = '2026-12-11T09:00:00.000Z';

it('upgrades sums that kept a deleted project, to match the entries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'usage-slices-'));
  const path = join(dir, 'workspace.sqlite');
  const old = openDatabase(path, {
    migrationsFolder: migrationsBefore(dir, '0135_usage_slices_project_delete'),
  });
  try {
    const db = old.db.$client;
    // Two entries of a project that was deleted (so no project now), one
    // imported and one by a run that is gone too.
    db.prepare(
      `INSERT INTO usage_entries (at, source, tool, model, session_id, request_id, input, output)
       VALUES ('2026-12-11T09:05:00.000Z', 'outside', 'claude', 'm', 's1', 'r1', 1234, 123)`,
    ).run();
    db.prepare(
      `INSERT INTO usage_entries (at, source, tool, model, input, output)
       VALUES ('2026-12-11T09:06:00.000Z', 'ariadne', 'claude', 'm', 50, 5)`,
    ).run();
    // The sums still name the project, and the import counts twice.
    const stale = (table: string, session: string | null, project: string) =>
      db
        .prepare(
          `INSERT INTO ${table} (start, source, tool, model, project, account, input, output, turns${session ? ', session' : ''})
           VALUES (?, ?, 'claude', 'm', ?, '', ?, ?, 1${session ? ', ?' : ''})`,
        )
        .run(
          START,
          session?.startsWith('run:') ? 'ariadne' : 'outside',
          project,
          session?.startsWith('run:') ? 50 : 1234,
          session?.startsWith('run:') ? 5 : 123,
          ...(session ? [session] : []),
        );
    stale('usage_slices', null, 'gone');
    stale('usage_session_slices', 'session:s1', 'gone');
    stale('usage_session_slices', 'run:gone', 'gone');
    old.close();

    const upgraded = openDatabase(path);
    try {
      const rows = (sql: string) => upgraded.db.$client.prepare(sql).all();
      expect(
        rows(
          `SELECT source, project, input, output, turns FROM usage_slices ORDER BY source`,
        ),
      ).toEqual([
        { source: 'ariadne', project: '', input: 50, output: 5, turns: 1 },
        { source: 'outside', project: '', input: 1234, output: 123, turns: 1 },
      ]);
      expect(
        rows(
          `SELECT session, project, input, turns FROM usage_session_slices ORDER BY session`,
        ),
      ).toEqual([
        // Counted once, and from the entries.
        { session: 'run:gone', project: '', input: 50, turns: 1 },
        { session: 'session:s1', project: '', input: 1234, turns: 1 },
      ]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
