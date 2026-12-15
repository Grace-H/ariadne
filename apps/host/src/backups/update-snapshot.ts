import { buildLabel } from '@ariadne/contracts';
import Database from 'better-sqlite3';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { forgetKeysIn } from '../db/forget-keys.ts';
import { appliedMigrations } from '../db/schema-version.ts';
import { noteRestoreName } from './restore-holds.ts';
import { fileStamp, stagedRestorePath } from './restore.ts';

/**
 * A failed update must leave a workspace the build it goes back to can read
 * (#1420). A new build's first start keeps a checked copy of the workspace
 * just before it migrates it (`keepUpdateSnapshot`), and an older build
 * that starts on a workspace a newer one migrated, within a day of that
 * copy, puts the copy back the way a restore does (`stageUpdateRollback`):
 * the migrated workspace, with what was done on the new build meanwhile,
 * goes to `before-restore`, and Backups says what happened. Without a copy
 * it can use, the build refuses to open the workspace
 * (`NewerWorkspaceError`) rather than read tables it does not know.
 *
 * The copy is made at the new host's start rather than before the
 * installer runs: the old host may still finish agent work after the
 * installer starts, and a copy made at the moment of migrating misses
 * none of it.
 */

/** Where the copy from before an update's migrations is kept. */
export function updateSnapshotFolder(databasePath: string): string {
  return join(dirname(databasePath), 'before-update');
}

/** `workspace-2026-12-14T20-23-00.sqlite`, named by when it was made. */
const SNAPSHOT =
  /^workspace-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.sqlite$/;

/**
 * How long a copy can be put back. A trial that fails rolls back within
 * minutes, and the trial record goes stale after a day (`update-rollback.ts`);
 * putting back an older copy would undo days of work.
 */
const ROLLBACK_WINDOW_MS = 24 * 60 * 60_000;

/**
 * Keeps a checked copy of the workspace before a build with migrations it
 * lacks migrates it, in place of any older copy, and deletes a copy older
 * than the rollback window. Call before opening the database. Returns the
 * copy's path, or undefined when no copy was needed or it failed: a failed
 * copy is logged and the update goes on, as it did before copies existed.
 */
export function keepUpdateSnapshot(options: {
  databasePath: string;
  /** How many migrations this build has (`knownMigrations`). */
  known: number;
  /** This build's version, to name the copy in Backups. */
  version?: string | undefined;
  now?: Date;
}): string | undefined {
  const { databasePath, known, version } = options;
  const now = options.now ?? new Date();
  const folder = updateSnapshotFolder(databasePath);
  const copy = join(folder, `workspace-${fileStamp(now)}.sqlite`);
  const partial = `${copy}.partial`;
  try {
    dropExpired(folder, now);
    if (!isRelease(version) || !existsSync(databasePath)) return undefined;
    const applied = migrationsIn(databasePath);
    // Nothing to migrate, or a file that is not a workspace yet.
    if (applied === 0 || applied >= known) return undefined;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    rmSync(partial, { force: true });
    const sqlite = new Database(databasePath, { fileMustExist: true });
    try {
      sqlite.prepare('VACUUM INTO ?').run(partial);
    } finally {
      sqlite.close();
    }
    if (!usable(partial, applied)) {
      throw new Error('the copy did not pass its check');
    }
    // A workspace from before migration 0038 still holds API keys.
    forgetKeysIn(partial);
    noteRestoreName(partial, snapshotName(version));
    renameSync(partial, copy);
    for (const name of snapshots(folder).slice(1)) {
      rmSync(join(folder, name), { force: true });
    }
    return copy;
  } catch (error) {
    console.error('[updates] could not keep a copy before migrating', error);
    try {
      rmSync(partial, { force: true });
    } catch {
      // The folder itself is the problem; the next start drops the piece.
    }
    return undefined;
  }
}

/**
 * When the workspace has migrations this build lacks and the newest copy
 * from before an update is within the rollback window and readable by this
 * build, stages it as a restore, so `applyStagedRestore` swaps it in and
 * keeps the migrated workspace in `before-restore`. Call before
 * `applyStagedRestore`; does nothing while a restore is already staged.
 * Returns the copy it staged, or undefined; never throws, and a workspace
 * still too new is then refused when it is opened.
 */
export function stageUpdateRollback(options: {
  databasePath: string;
  known: number;
  /** This build's version: only a release puts a copy back. */
  version?: string | undefined;
  now?: Date;
}): string | undefined {
  const { databasePath, known } = options;
  const now = options.now ?? new Date();
  const staged = stagedRestorePath(databasePath);
  if (!isRelease(options.version)) return undefined;
  if (!existsSync(databasePath) || existsSync(staged)) return undefined;
  try {
    if (migrationsIn(databasePath) <= known) return undefined;
    const folder = updateSnapshotFolder(databasePath);
    const newest = snapshots(folder)[0];
    const at = newest === undefined ? undefined : madeAt(newest);
    if (newest === undefined || at === undefined || !fresh(at, now)) {
      console.error(
        '[updates] the workspace is from a newer build and no copy from before the update can be put back',
      );
      return undefined;
    }
    const copy = join(folder, newest);
    if (!usable(copy, known, { atMost: true })) {
      console.error(
        `[updates] the copy from before the update (${newest}) cannot be read by this build`,
      );
      return undefined;
    }
    renameSync(copy, staged);
    console.log(
      `[updates] the workspace is from a newer build: putting back ${newest}`,
    );
    return copy;
  } catch (error) {
    console.error(
      '[updates] could not put back the copy from before the update',
      error,
    );
    return undefined;
  }
}

/**
 * Deletes the copies from before an update. A restore calls it: a copy made
 * earlier would otherwise be put back over the restored workspace by an
 * older build started the same day.
 */
export function dropUpdateSnapshots(databasePath: string): void {
  try {
    rmSync(updateSnapshotFolder(databasePath), {
      recursive: true,
      force: true,
    });
  } catch (error) {
    console.error(
      '[updates] could not delete the copy from before an update',
      error,
    );
  }
}

/**
 * Whether `version` is a released build. A development host (no version, or
 * `0.0.0`) neither keeps copies nor puts one back: switching a checkout
 * between branches would otherwise copy the workspace each time and swap
 * it back on the way down. It still refuses a newer workspace.
 */
function isRelease(version: string | undefined): version is string {
  return (
    version !== undefined &&
    version !== '0.0.0' &&
    /^\d+\.\d+\.\d+$/.test(version)
  );
}

/** What Backups calls the copy once it is put back. */
function snapshotName(version: string): string {
  return `the copy made before the update to ${buildLabel(version)}`;
}

/** The migrations the workspace at `path` has had, read without changing it. */
function migrationsIn(path: string): number {
  const sqlite = new Database(path, { readonly: true, fileMustExist: true });
  try {
    return appliedMigrations(sqlite);
  } finally {
    sqlite.close();
  }
}

/**
 * Whether the copy at `path` is whole and has had exactly `migrations`
 * migrations, or with `atMost`, some and no more than that.
 */
function usable(
  path: string,
  migrations: number,
  { atMost = false }: { atMost?: boolean } = {},
): boolean {
  try {
    const sqlite = new Database(path, { readonly: true, fileMustExist: true });
    try {
      if (sqlite.pragma('quick_check', { simple: true }) !== 'ok') return false;
      const applied = appliedMigrations(sqlite);
      return atMost
        ? applied > 0 && applied <= migrations
        : applied === migrations;
    } finally {
      sqlite.close();
    }
  } catch (error) {
    console.warn(`[updates] could not check ${path}`, error);
    return false;
  }
}

/** The copies in `folder`, newest first: their names sort by time. */
function snapshots(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => SNAPSHOT.test(name))
    .sort()
    .reverse();
}

/** When a copy named by `SNAPSHOT` was made. */
function madeAt(name: string): Date | undefined {
  const match = SNAPSHOT.exec(name);
  if (!match) return undefined;
  const [, day, hours, minutes, seconds] = match;
  const at = new Date(`${day}T${hours}:${minutes}:${seconds}Z`);
  return Number.isNaN(at.getTime()) ? undefined : at;
}

/**
 * Whether a copy made `at` can still be put back. A clock set back since
 * gives a negative age, which counts as fresh: a copy is never lost to that.
 */
function fresh(at: Date, now: Date): boolean {
  return now.getTime() - at.getTime() < ROLLBACK_WINDOW_MS;
}

/**
 * Deletes copies past the rollback window, and pieces of one a crash left
 * half-made: no rollback can use them, and each is a whole workspace.
 */
function dropExpired(folder: string, now: Date): void {
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder)) {
    const at = madeAt(name);
    const expired = at !== undefined && !fresh(at, now);
    if (expired || name.endsWith('.sqlite.partial')) {
      rmSync(join(folder, name), { force: true });
    }
  }
}
