import {
  MIGRATIONS_FOLDER,
  openDatabase,
  type OpenedDatabase,
} from '../db/index.ts';
import { knownMigrations } from '../db/schema-version.ts';
import {
  applyStagedRestore,
  forgetSetAsideKeys,
  pruneSetAside,
  setAsideFolder,
} from './restore.ts';
import { holdRestoredWork } from './restore-holds.ts';
import {
  dropUpdateSnapshots,
  keepUpdateSnapshot,
  stageUpdateRollback,
} from './update-snapshot.ts';

/**
 * Puts back the copy from before an update when a newer build migrated the
 * workspace (#1420), applies a staged restore, deletes all but the newest
 * copies restores set aside, keeps a copy before migrating, opens and
 * migrates the database, then forgets any API keys left in data set aside
 * by a restore and holds the scheduled work a restore brought back.
 */
export function openHostDatabase(options: {
  databasePath: string;
  migrationsFolder?: string | undefined;
  /** This build's version, to name the copy kept before migrating. */
  version?: string | undefined;
}): OpenedDatabase {
  const { databasePath, migrationsFolder = MIGRATIONS_FOLDER } = options;
  const onDisk = databasePath !== ':memory:';
  if (onDisk) {
    const known = knownMigrations(migrationsFolder);
    stageUpdateRollback({ databasePath, known, version: options.version });
    const setAside = applyStagedRestore(databasePath);
    if (setAside)
      console.log(`[host] restored a backup; kept the old data in ${setAside}`);
    pruneSetAside(databasePath, setAside);
    // A restore set the workspace before it aside already, and makes any
    // copy from before an update older than what it restored.
    if (setAside) dropUpdateSnapshots(databasePath);
    else keepUpdateSnapshot({ databasePath, known, version: options.version });
  }
  const database = openDatabase(databasePath, { migrationsFolder });
  if (onDisk) {
    forgetSetAsideKeys(databasePath);
    // Before anything can send mail or start a scheduled run.
    holdRestoredWork(database.db, setAsideFolder(databasePath));
  }
  return database;
}
