import type Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Which migrations a workspace has had, against which ones this build knows.
 * Drizzle's migrator only applies the migrations a workspace lacks, so on a
 * workspace a newer build migrated it applies nothing and leaves this build
 * reading tables and columns it does not know (#1420): a rollback after a
 * failed update did that. Counting rows is the check a restore already
 * makes (`checkBackup`).
 */

/** What the user reads when a build refuses a workspace from a newer one. */
const NEWER_WORKSPACE_MESSAGE =
  'Your workspace was last opened by a newer version of Ariadne, which this version cannot read safely. Nothing in it was changed. Update Ariadne in Settings › Ariadne › Updates to open it.';

/** A workspace that a newer build migrated: this build must not open it. */
export class NewerWorkspaceError extends Error {
  constructor() {
    super(NEWER_WORKSPACE_MESSAGE);
    this.name = 'NewerWorkspaceError';
  }
}

/** How many migrations the build with `migrationsFolder` has. */
export function knownMigrations(migrationsFolder: string): number {
  const journal: unknown = JSON.parse(
    readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  );
  const entries =
    typeof journal === 'object' && journal !== null && 'entries' in journal
      ? journal.entries
      : undefined;
  if (!Array.isArray(entries)) {
    throw new Error(`No migration journal in ${migrationsFolder}`);
  }
  return entries.length;
}

/** How many migrations the open workspace has had; 0 for a new one. */
export function appliedMigrations(sqlite: Database.Database): number {
  const table = sqlite
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'",
    )
    .get();
  if (table === undefined) return 0;
  const count = sqlite
    .prepare('SELECT count(*) FROM __drizzle_migrations')
    .pluck()
    .get();
  if (typeof count !== 'number') {
    throw new Error('The migrations table of this workspace is unreadable');
  }
  return count;
}
