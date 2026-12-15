import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { openDatabase } from './db/index.ts';
import { pageReminders } from './db/page-reminders-schema.ts';
import { fromMarkdown } from './markdown/parse.ts';
import { migrationsBefore } from './test-migrations.ts';
import { openWorkspace } from './workspace.ts';

it('upgrades a database saved before page reminders and keeps its pages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'page-reminders-'));
  const path = join(dir, 'workspace.sqlite');
  const old = openDatabase(path, {
    migrationsFolder: migrationsBefore(dir, '0131_conscious_salo'),
  });
  try {
    old.db.$client
      .prepare(
        `INSERT INTO pages (id, title, position, created_at, updated_at)
         VALUES ('old', 'Old page', 0, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      )
      .run();
    expect(
      old.db.$client
        .prepare(`SELECT name FROM sqlite_master WHERE name = 'page_reminders'`)
        .get(),
    ).toBeUndefined();
    old.close();
    const upgraded = openDatabase(path);
    try {
      const { pages } = openWorkspace(upgraded.db, {});
      expect(pages.list().map((page) => page.id)).toEqual(['old']);
      expect(upgraded.db.select().from(pageReminders).all()).toEqual([]);
      // A page saved after the upgrade with a chip in the future is armed.
      const { id } = pages.create(null, 'New');
      const doc = new Y.Doc();
      Y.applyUpdate(doc, pages.load(id));
      doc
        .getXmlFragment('content')
        .insert(0, fromMarkdown('[x](ariadne:date/2999-01-01T09:00)'));
      pages.applyUpdate(id, Y.encodeStateAsUpdate(doc));
      expect(upgraded.db.select().from(pageReminders).all()).toEqual([
        { pageId: id, due: '2999-01-01T09:00', taken: false },
      ]);
    } finally {
      upgraded.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
