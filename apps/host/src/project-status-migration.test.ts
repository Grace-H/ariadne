import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from './db/index.ts';
import { PageStore } from './pages.ts';
import { TaskStore } from './tasks/store.ts';
import { ProjectStore } from './projects.ts';
import { migrationsBefore } from './test-migrations.ts';

it('gives projects from an older database an empty goal and no status', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ariadne-status-'));
  const file = join(dir, 'workspace.db');
  try {
    const old = openDatabase(file, {
      migrationsFolder: migrationsBefore(dir, '0127_soft_beyonder'),
    });
    let id: string;
    try {
      id = 'garden';
      old.db.$client
        .prepare(
          `INSERT INTO projects (id, name, position, created_at, updated_at)
           VALUES (?, 'Garden', 1, '2026-12-01', '2026-12-01')`,
        )
        .run(id);
    } finally {
      old.close();
    }

    const database = openDatabase(file);
    try {
      const projects = new ProjectStore(
        database.db,
        new PageStore(database.db),
        new TaskStore(database.db),
      );
      expect(projects.get(id)).toMatchObject({ goal: '' });
      expect(projects.get(id).status ?? null).toBeNull();
      const saved = projects.update(id, { status: 'At risk', note: 'Rain' });
      expect(saved).toMatchObject({ status: 'At risk' });
      expect(saved.statusId).toEqual(expect.any(Number));
      expect(
        database.db.$client
          .prepare('SELECT note FROM project_updates WHERE project_id = ?')
          .all(id),
      ).toEqual([{ note: 'Rain' }]);
    } finally {
      database.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
