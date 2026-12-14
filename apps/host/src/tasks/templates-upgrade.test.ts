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
import { TaskTemplateDraft } from '@ariadne/contracts';
import { expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, openDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from './store.ts';

it('adds templates to a workspace from before them and keeps its projects and tasks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'templates-upgrade-'));
  try {
    // The migrations as they were before the one that makes `task_templates`.
    const older = join(dir, 'drizzle');
    cpSync(MIGRATIONS_FOLDER, older, { recursive: true });
    const journalFile = join(older, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
      entries: { tag: string }[];
    };
    const making = journal.entries.find((entry) =>
      readFileSync(
        join(MIGRATIONS_FOLDER, `${entry.tag}.sql`),
        'utf8',
      ).includes('CREATE TABLE `task_templates`'),
    );
    if (!making) throw new Error('The task templates migration is missing');
    journal.entries = journal.entries.slice(0, journal.entries.indexOf(making));
    writeFileSync(journalFile, JSON.stringify(journal));
    const file = join(dir, 'workspace.db');
    openDatabase(file, { migrationsFolder: older }).close();
    const raw = new Database(file);
    expect(
      raw
        .prepare("SELECT name FROM sqlite_master WHERE name = 'task_templates'")
        .all(),
    ).toEqual([]);
    raw
      .prepare(
        "INSERT INTO workspace_meta (key, value) VALUES ('next_task_number', '2')",
      )
      .run();
    raw
      .prepare(
        "INSERT INTO tasks (id, number, title, status, position, created_at, updated_at) VALUES ('t1', 1, 'Old task', 'todo', 0, '2020-01-01T00:00:00.000Z', '2020-01-01T00:00:00.000Z')",
      )
      .run();
    raw.close();

    const after = openDatabase(file);
    try {
      const tasks = new TaskStore(after.db);
      const pages = new PageStore(after.db);
      const projects = new ProjectStore(after.db, pages, tasks);
      const game = projects.create('Game').id;
      expect(tasks.list().map((t) => t.title)).toEqual(['Old task']);
      const saved = tasks.templates.save(
        TaskTemplateDraft.parse({
          projectId: game,
          name: 'Bug',
          prefix: 'B: ',
        }),
      );
      expect(tasks.templates.apply(game, saved.id, 'x', 'app').task.title).toBe(
        'B: x',
      );
    } finally {
      after.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
