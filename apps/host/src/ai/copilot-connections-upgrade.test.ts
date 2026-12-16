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

it('keeps the connections of a workspace from before Copilot connections, takes a Copilot one and refuses an unknown tool', () => {
  const dir = mkdtempSync(join(tmpdir(), 'copilot-connections-upgrade-'));
  try {
    // The migrations as they were before this one: all but the one that
    // limits `ai_connections` to the four tools.
    const older = join(dir, 'drizzle');
    cpSync(MIGRATIONS_FOLDER, older, { recursive: true });
    const journalFile = join(older, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
      entries: { tag: string }[];
    };
    const copilot = journal.entries.find((entry) =>
      readFileSync(
        join(MIGRATIONS_FOLDER, `${entry.tag}.sql`),
        'utf8',
      ).includes("'gemini', 'copilot'"),
    );
    if (!copilot)
      throw new Error('The Copilot connections migration is missing');
    journal.entries = journal.entries.slice(
      0,
      journal.entries.indexOf(copilot),
    );
    writeFileSync(journalFile, JSON.stringify(journal));
    const file = join(dir, 'workspace.db');
    openDatabase(file, { migrationsFolder: older }).close();
    const raw = new Database(file);
    const insert = raw.prepare(
      `INSERT INTO ai_connections (id, harness, name, folder, created_at)
       VALUES (?, ?, ?, ?, '2020-01-01T00:00:00.000Z')`,
    );
    insert.run('claude-0a1b2c3d', 'claude', 'Work', '/folders/claude');
    insert.run('gemini-0a1b2c3d', 'gemini', 'Home', null);
    raw
      .prepare(
        `INSERT INTO identities (id, name, claude, codex, gemini, created_at)
       VALUES (?, 'Personal', 'claude', 'codex', 'gemini', '2020-01-01T00:00:00.000Z')`,
      )
      .run('00000000-0000-4000-8000-000000000001');
    raw.close();

    const after = openDatabase(file);
    after.close();
    const upgraded = new Database(file);
    try {
      expect(
        upgraded
          .prepare("SELECT copilot FROM identities WHERE name = 'Personal'")
          .get(),
      ).toEqual({ copilot: 'copilot' });
      expect(
        upgraded
          .prepare(
            'SELECT id, harness, name, folder FROM ai_connections ORDER BY id',
          )
          .all(),
      ).toEqual([
        {
          id: 'claude-0a1b2c3d',
          harness: 'claude',
          name: 'Work',
          folder: '/folders/claude',
        },
        {
          id: 'gemini-0a1b2c3d',
          harness: 'gemini',
          name: 'Home',
          folder: null,
        },
      ]);
      upgraded
        .prepare(
          `INSERT INTO ai_connections (id, harness, name, folder, created_at)
           VALUES ('copilot-0a1b2c3d', 'copilot', 'Work', NULL, '2020-01-01T00:00:00.000Z')`,
        )
        .run();
      expect(() =>
        upgraded
          .prepare(
            `INSERT INTO ai_connections (id, harness, name, folder, created_at)
             VALUES ('other-0a1b2c3d', 'other', 'x', NULL, '2020-01-01T00:00:00.000Z')`,
          )
          .run(),
      ).toThrow();
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
