import Database from 'better-sqlite3';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, openDatabase } from '../db/index.ts';
import { TaskStore } from './store.ts';

it('archives done tasks of a workspace from before archiving, once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'archive-upgrade-'));
  try {
    // The migrations as they were before this one: all but the last.
    const older = join(dir, 'drizzle');
    cpSync(MIGRATIONS_FOLDER, older, { recursive: true });
    const journalFile = join(older, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
      entries: { tag: string }[];
    };
    const archiving = journal.entries.find((entry) =>
      readFileSync(
        join(MIGRATIONS_FOLDER, `${entry.tag}.sql`),
        'utf8',
      ).includes('`archive_state`'),
    );
    if (!archiving) throw new Error('The archive migration is missing');
    journal.entries = journal.entries.slice(
      0,
      journal.entries.indexOf(archiving),
    );
    writeFileSync(journalFile, JSON.stringify(journal));
    const file = join(dir, 'workspace.db');
    const before = openDatabase(file, { migrationsFolder: older });
    before.close();
    const raw = new Database(file);
    const row = (id: string, number: number, status: string, doneAt?: string) =>
      raw
        .prepare(
          `INSERT INTO tasks (id, number, title, status, position, done_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, 0, ?, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')`,
        )
        .run(id, number, id, status, doneAt ?? null);
    row('old', 1, 'done', '2020-01-02T00:00:00.000Z');
    row('recent', 2, 'done', '2099-01-01T00:00:00.000Z');
    row('open', 3, 'todo');
    raw.close();

    const after = openDatabase(file);
    try {
      const tasks = new TaskStore(after.db);
      expect(tasks.all().map((t) => t.archived)).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
      tasks.archive.run(new Date('2024-06-01T00:00:00Z'));
      expect(
        tasks
          .list()
          .map((t) => t.id)
          .sort(),
      ).toEqual(['open', 'recent']);
      expect(tasks.all().find((t) => t.id === 'old')?.archived).toBe(true);
      expect(tasks.archive.restore('old')).toBe(true);
      tasks.archive.run(new Date('2024-06-01T00:00:00Z'));
      expect(tasks.list()).toHaveLength(3);
    } finally {
      after.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
