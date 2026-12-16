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
import { pagePropertyValues, properties } from '../db/databases-schema.ts';

it('keeps the properties and values of a workspace from before AI fill and gives them no fill or mark', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fill-upgrade-'));
  try {
    // The migrations as they were before AI fill: all but the one that adds `ai_fill`.
    const older = join(dir, 'drizzle');
    cpSync(MIGRATIONS_FOLDER, older, { recursive: true });
    const journalFile = join(older, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalFile, 'utf8')) as {
      entries: { tag: string }[];
    };
    const filling = journal.entries.find((entry) =>
      readFileSync(
        join(MIGRATIONS_FOLDER, `${entry.tag}.sql`),
        'utf8',
      ).includes('`ai_fill`'),
    );
    if (!filling) throw new Error('The AI fill migration is missing');
    journal.entries = journal.entries.slice(
      0,
      journal.entries.indexOf(filling),
    );
    writeFileSync(journalFile, JSON.stringify(journal));
    const file = join(dir, 'workspace.db');
    openDatabase(file, { migrationsFolder: older }).close();
    const raw = new Database(file);
    raw.pragma('foreign_keys = OFF');
    raw
      .prepare(
        `INSERT INTO properties (id, database_id, name, type, options, position, created_at)
         VALUES ('p1', 'd1', 'Summary', 'text', '{}', 0, '2020-01-01T00:00:00.000Z')`,
      )
      .run();
    raw
      .prepare(
        `INSERT INTO page_property_values (page_id, property_id, value) VALUES ('r1', 'p1', '"typed by hand"')`,
      )
      .run();
    raw.close();

    const after = openDatabase(file);
    try {
      const [property] = after.db.select().from(properties).all();
      expect(property).toMatchObject({ id: 'p1', name: 'Summary', fill: null });
      const [value] = after.db.select().from(pagePropertyValues).all();
      expect(value).toMatchObject({ value: 'typed by hand', aiFill: null });
    } finally {
      after.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
