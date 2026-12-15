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

it('keeps every task’s status when a workspace from before project statuses opens', () => {
  const dir = mkdtempSync(join(tmpdir(), 'statuses-upgrade-'));
  try {
    // The migrations as they were before this one: all but the last.
    const older = join(dir, 'drizzle');
    cpSync(MIGRATIONS_FOLDER, older, { recursive: true });
    const journalFile = join(older, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
      entries: { tag: string }[];
    };
    const adding = journal.entries.find((entry) =>
      readFileSync(
        join(MIGRATIONS_FOLDER, `${entry.tag}.sql`),
        'utf8',
      ).includes('CREATE TABLE `task_statuses`'),
    );
    if (!adding) throw new Error('The task statuses migration is missing');
    journal.entries = journal.entries.slice(0, journal.entries.indexOf(adding));
    writeFileSync(journalFile, JSON.stringify(journal));
    const file = join(dir, 'workspace.db');
    openDatabase(file, { migrationsFolder: older }).close();

    const raw = new Database(file);
    raw
      .prepare(
        `INSERT INTO projects (id, name, position, created_at, updated_at) VALUES ('p', 'Game', 0, 'x', 'x')`,
      )
      .run();
    const row = (
      id: string,
      number: number,
      status: string,
      project?: string,
    ) =>
      raw
        .prepare(
          `INSERT INTO tasks (id, number, title, status, position, project_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')`,
        )
        .run(id, number, id, status, number, project ?? null);
    row('a', 1, 'todo', 'p');
    row('b', 2, 'doing', 'p');
    row('c', 3, 'done');
    raw.close();

    const after = openDatabase(file);
    try {
      const tasks = new TaskStore(after.db);
      expect(tasks.all().map((t) => [t.id, t.status, t.statusId])).toEqual([
        ['a', 'todo', undefined],
        ['b', 'doing', undefined],
        ['c', 'done', undefined],
      ]);
      // Setting the project's own statuses afterwards keeps them too.
      tasks.statuses.customize('p');
      expect(tasks.get('b').status).toBe('doing');
      expect(tasks.get('b').statusId).toBe(
        tasks.statuses.list('p').find((s) => s.name === 'Doing')?.id,
      );
    } finally {
      after.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
