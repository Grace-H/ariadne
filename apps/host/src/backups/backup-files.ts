import {
  type Backup,
  BackupName,
  isEncryptedBackup,
  KEPT_BACKUPS,
} from '@ariadne/contracts';
import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { BackupStopped } from './shared-files.ts';

/* The files in the backup folder, and how a backup that failed is told apart. */

export function backupName(day: string, encrypted: boolean): string {
  return `ariadne-${day}.sqlite${encrypted ? '.enc' : ''}`;
}

const BACKUP_DAY = /^ariadne-(\d{4}-\d{2}-\d{2})\./;

/** The backups in `folder`, newest first. Other files are left alone. */
export async function listBackups(folder: string): Promise<Backup[]> {
  const names = (await readdir(folder))
    .filter((name) => BackupName.safeParse(name).success)
    .sort()
    .reverse();
  const backups: Backup[] = [];
  for (const name of names) {
    // Removed meanwhile, or not a file: not a backup.
    const info = await stat(join(folder, name)).catch(() => undefined);
    if (!info?.isFile()) continue;
    backups.push({
      name,
      day: BACKUP_DAY.exec(name)?.[1] ?? '',
      at: info.mtime.toISOString(),
      bytes: info.size,
      encrypted: isEncryptedBackup(name),
    });
  }
  return backups;
}

/** Half-written copies a crash left behind (see `#write`). */
const PARTIAL = /^\.ariadne-\d{4}-\d{2}-\d{2}\.sqlite(\.enc)?\.partial$/;

/**
 * Removes all but the newest `KEPT_BACKUPS` backups, and copies left
 * half-written. Call only once no backup is being written.
 */
export async function prune(folder: string): Promise<void> {
  const backups = await listBackups(folder);
  const partials = (await readdir(folder)).filter((name) => PARTIAL.test(name));
  // Counted by day: a day left with a plain and an encrypted file takes one slot.
  const days = [...new Set(backups.map((backup) => backup.day))];
  const kept = new Set(days.slice(0, KEPT_BACKUPS));
  for (const name of [
    ...backups
      .filter((backup) => !kept.has(backup.day))
      .map((backup) => backup.name),
    ...partials,
  ]) {
    await rm(join(folder, name), { force: true });
  }
}

/** Rethrows a failure while making the backup copy as a `SnapshotError`. */
export function asSnapshotError(error: unknown): never {
  throw error instanceof BackupStopped ? error : new SnapshotError(error);
}

/** Taking the snapshot failed: a problem on this computer, not the folder. */
export class SnapshotError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}
