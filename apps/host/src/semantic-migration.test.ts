import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import * as Y from 'yjs';
import { openDatabase } from './db/index.ts';
import { TaskStore } from './tasks/store.ts';
import { migrationsBefore } from './test-migrations.ts';

function comment(text: string): Uint8Array {
  const doc = new Y.Doc();
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment('content').push([paragraph]);
  return Y.encodeStateAsUpdate(doc);
}

it('marks only tasks with comments for a new read when a workspace upgrades', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ariadne-meaning-'));
  const file = join(dir, 'workspace.db');
  try {
    const old = openDatabase(file, {
      migrationsFolder: migrationsBefore(dir, '0126_task_comment_meaning'),
    });
    // The store reads columns added after this build; the real migration adds it again below.
    old.db.$client.exec(
      `ALTER TABLE task_property_values ADD COLUMN ai_fill text;
       ALTER TABLE tasks ADD COLUMN milestone_id text;
       ALTER TABLE tasks ADD COLUMN status_id text;
       CREATE TABLE task_statuses (id text PRIMARY KEY, project_id text, name text, color text, kind text, position integer, created_at text)`,
    );
    let talked: string, deleted: string, quiet: string;
    try {
      const tasks = new TaskStore(old.db);
      talked = tasks.create('Talked about').id;
      deleted = tasks.create('Comment removed').id;
      quiet = tasks.create('No comments').id;
      tasks.comments.add(talked, comment('Wave generation'), undefined);
      const gone = tasks.comments.add(deleted, comment('Milk'), undefined);
      tasks.comments.delete(gone.comment!.id, undefined);
      old.db.$client
        .prepare(
          `INSERT INTO semantic_items (kind, item_id, title, hash, stale)
           SELECT 'task', id, title, 'old', 0 FROM tasks`,
        )
        .run();
    } finally {
      old.db.$client.exec(
        `ALTER TABLE task_property_values DROP COLUMN ai_fill;
         ALTER TABLE tasks DROP COLUMN milestone_id;
         ALTER TABLE tasks DROP COLUMN status_id;
         DROP TABLE task_statuses`,
      );
      old.close();
    }

    const database = openDatabase(file);
    try {
      const sqlite = database.db.$client;
      const stale = () =>
        sqlite
          .prepare<[], { item_id: string; stale: number }>(
            'SELECT item_id, stale FROM semantic_items',
          )
          .all()
          .filter((row) => row.stale === 1)
          .map((row) => row.item_id)
          .sort();
      expect(stale()).toEqual([talked]);

      // The new triggers: a comment added, edited or deleted marks its task.
      sqlite.prepare('UPDATE semantic_items SET stale = 0').run();
      const tasks = new TaskStore(database.db);
      const added = tasks.comments.add(quiet, comment('Spawning'), undefined);
      expect(stale()).toEqual([quiet]);
      sqlite.prepare('UPDATE semantic_items SET stale = 0').run();
      tasks.comments.delete(added.comment!.id, undefined);
      expect(stale()).toEqual([quiet]);
    } finally {
      database.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
