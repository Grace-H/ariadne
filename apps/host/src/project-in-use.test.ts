import { getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from 'vitest';
import { openDatabase } from './db/index.ts';
import { PROJECT_TABLES } from './project-in-use.ts';

describe('projectInUse', () => {
  it('checks every table that points at a project', () => {
    const database = openDatabase(':memory:');
    try {
      const tables = database.db.$client
        .prepare(
          `SELECT m.name AS name FROM sqlite_master m
           JOIN pragma_foreign_key_list(m.name) f
           WHERE m.type = 'table' AND f."table" = 'projects' AND f."from" = 'project_id'`,
        )
        .all() as { name: string }[];
      const found = tables.map((t) => t.name).sort();
      const listed: string[] = PROJECT_TABLES.map((t) =>
        is(t, SQLiteTable) ? getTableName(t) : 'live_pages',
      );
      // Left out on purpose: folders belong to the project, the trash holds
      // work that can be restored alone, usage is history that stays, and a
      // project's own task statuses go with it (its tasks are checked), and
      // where a repository's new branches start and how its copies are set
      // up are settings, and how its setup last ended is a record of those.
      const apart = [
        'repository_branch_starts',
        'repository_setups',
        'repository_setup_results',
        'project_folders',
        'pages',
        'task_trash',
        'usage_entries',
        'task_statuses',
      ];
      expect(found.length).toBeGreaterThan(0);
      expect(
        found.filter((n) => !apart.includes(n) && !listed.includes(n)),
      ).toEqual([]);
    } finally {
      database.close();
    }
  });
});
