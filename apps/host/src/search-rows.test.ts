import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase, type WorkspaceDb } from './db/index.ts';
import { WRITE_BODY, WRITE_PROPERTIES } from './search.ts';
import { typicalMs } from '../../../test-fixtures/timing.ts';
import { migrationsBefore } from './test-migrations.ts';

function expectRowLookup(db: WorkspaceDb, sql: string, ...args: string[]) {
  const plan = db.$client
    .prepare<string[], { detail: string }>(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...args)
    .map((step) => step.detail);
  // FTS5 reports INDEX 0: for a full scan and INDEX 0:= for a rowid lookup.
  expect(plan.join('\n')).toContain('INDEX 0:=');
  expect(plan.join('\n')).toMatch(
    /SEARCH (page|conversation)_search_rows USING/,
  );
}

it.each([WRITE_BODY, WRITE_PROPERTIES])('finds one row for %s', (sql) => {
  const database = openDatabase(':memory:');
  try {
    expectRowLookup(database.db, sql, 'text', 'page');
  } finally {
    database.close();
  }
});

it.each([
  'pages_search_rename',
  'pages_search_delete',
  'conversations_search_rename',
  'conversations_search_delete',
])('%s finds the search row by rowid', (trigger) => {
  const database = openDatabase(':memory:');
  try {
    // SQLite omits trigger steps from the outer statement's query plan.
    // Explain the installed trigger's FTS write with values for NEW and OLD.
    const sql = database.db.$client
      .prepare<[string], string>(
        "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = ?",
      )
      .pluck()
      .get(trigger);
    const write = sql?.split('BEGIN')[1]?.split(';')[0];
    if (!write) throw new Error(`Missing write in ${trigger}`);
    expectRowLookup(
      database.db,
      write.replace(/(?:new|old)\.`(?:id|title)`/gi, "'value'"),
    );
  } finally {
    database.close();
  }
});

it('keeps existing search rows and their text through migration and VACUUM', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ariadne-search-rows-'));
  const file = join(dir, 'workspace.db');
  try {
    const old = openDatabase(file, {
      migrationsFolder: migrationsBefore(dir, '0119_search_rowids'),
    });
    try {
      // Leave holes in both indexes. The existing text is only in FTS.
      old.db.$client.exec(`
        INSERT INTO pages (id, title, position) VALUES ('a', 'First', 1), ('b', 'Ferry', 2);
        DELETE FROM pages WHERE id = 'a';
        UPDATE page_search SET body = 'timetable', properties = 'weekend';
        INSERT INTO conversations (id, title, created_at, updated_at)
          VALUES ('a', 'First', '2026-12-01', '2026-12-01'), ('b', 'Harbour', '2026-12-01', '2026-12-01');
        DELETE FROM conversations WHERE id = 'a';
      `);
    } finally {
      old.close();
    }

    const database = openDatabase(file);
    try {
      const sqlite = database.db.$client;
      sqlite.exec(`
        VACUUM;
        INSERT INTO pages (id, title, position) VALUES ('a', 'Other', 1);
        INSERT INTO conversations (id, title, created_at, updated_at)
          VALUES ('a', 'Other', '2026-12-02', '2026-12-02');
        UPDATE pages SET title = 'Boat' WHERE id = 'b';
        UPDATE conversations SET title = 'Port' WHERE id = 'b';
        DELETE FROM pages WHERE id = 'a';
        DELETE FROM conversations WHERE id = 'a';
      `);
      expect(sqlite.prepare('SELECT rowid, * FROM page_search').all()).toEqual([
        {
          rowid: 2,
          page_id: 'b',
          title: 'Boat',
          body: 'timetable',
          properties: 'weekend',
        },
      ]);
      expect(
        sqlite.prepare('SELECT rowid, * FROM conversation_search').all(),
      ).toEqual([{ rowid: 2, conversation_id: 'b', title: 'Port' }]);
      for (const table of ['page_search_rows', 'conversation_search_rows']) {
        expect(sqlite.prepare(`SELECT id FROM ${table}`).all()).toEqual([
          { id: 'b' },
        ]);
      }
    } finally {
      database.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('keeps both maps equal to the index rowids on a fresh database', () => {
  const database = openDatabase(':memory:');
  try {
    const sqlite = database.db.$client;
    sqlite.exec(`
      INSERT INTO pages (id, title, position) VALUES ('a', 'One', 1), ('b', 'Two', 2);
      INSERT INTO conversations (id, title, created_at, updated_at)
        VALUES ('a', 'One', '2026-12-01', '2026-12-01'), ('b', 'Two', '2026-12-01', '2026-12-01');
      UPDATE pages SET title = 'Uno' WHERE id = 'a';
      UPDATE conversations SET title = 'Uno' WHERE id = 'b';
    `);
    expect(
      sqlite
        .prepare(
          'SELECT s.rowid, s.page_id, s.title FROM page_search s JOIN page_search_rows r ON r.row = s.rowid AND r.id = s.page_id ORDER BY s.rowid',
        )
        .all(),
    ).toEqual([
      { rowid: 1, page_id: 'a', title: 'Uno' },
      { rowid: 2, page_id: 'b', title: 'Two' },
    ]);
    expect(
      sqlite
        .prepare(
          'SELECT s.rowid, s.conversation_id, s.title FROM conversation_search s JOIN conversation_search_rows r ON r.row = s.rowid AND r.id = s.conversation_id ORDER BY s.rowid',
        )
        .all(),
    ).toEqual([
      { rowid: 1, conversation_id: 'a', title: 'One' },
      { rowid: 2, conversation_id: 'b', title: 'Uno' },
    ]);
  } finally {
    database.close();
  }
});

it('writing text for a page with no search row changes nothing', () => {
  const database = openDatabase(':memory:');
  try {
    const sqlite = database.db.$client;
    expect(sqlite.prepare(WRITE_BODY).run('text', 'missing').changes).toBe(0);
  } finally {
    database.close();
  }
});

it('stays quick to write page text in a large workspace', () => {
  const database = openDatabase(':memory:');
  try {
    const sqlite = database.db.$client;
    sqlite.transaction(() => {
      const add = sqlite.prepare(
        'INSERT INTO pages (id, title, position) VALUES (?, ?, ?)',
      );
      for (let at = 0; at < 10_000; at += 1)
        add.run(`p${at}`, `Page ${at}`, at);
    })();
    const write = sqlite.prepare(WRITE_BODY);
    let at = 0;
    // A full scan of 10,000 rows takes about 2 ms a write; a lookup 0.03 ms.
    // 200 writes in under 100 ms (0.5 ms each) tells them apart on a busy CI.
    const ms = typicalMs(() => {
      for (let count = 0; count < 200; count += 1) {
        write.run('words', `p${(at += 37) % 10_000}`);
      }
    });
    expect(ms).toBeLessThan(100);
  } finally {
    database.close();
  }
});
