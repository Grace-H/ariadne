import { realpath, stat } from 'node:fs/promises';
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { isInside } from '../projects.ts';
import { RpcError } from '../rpc.ts';

/* The backup folder's checks and its problems in words a user can act on. */

/** The workspace meta key that holds the backup folder. */
export const BACKUP_FOLDER_KEY = 'backups.folder';

/** Why a backup folder may not sit in a shared folder, or hold one. */
export const OVERLAP_PROBLEM =
  'The backup folder and a project’s shared folder may not be inside each other: every backup would hold the earlier ones. Choose another folder.';

/**
 * `path` with every link followed, also when its last parts are not there
 * yet (the nearest folder that is, then the rest).
 */
async function realPathOf(path: string): Promise<string> {
  const full = resolve(path);
  try {
    return await realpath(full);
  } catch {
    const up = dirname(full);
    if (up === full) return full;
    return join(await realPathOf(up), basename(full));
  }
}

/** Whether one folder is the other or inside it, by name or through links. */
export async function foldersOverlap(a: string, b: string): Promise<boolean> {
  if (isInside(a, b) || isInside(b, a)) return true;
  const [real, other] = await Promise.all([realPathOf(a), realPathOf(b)]);
  return isInside(real, other) || isInside(other, real);
}

/**
 * Where the backup folder sits inside the shared folder `shared`, as the
 * `/` paths a walk of it meets it at: `""` when the shared folder is the
 * backup folder or inside it (nothing of it may go in a backup), a path
 * for a folder inside it; none when they do not overlap. Both names
 * are tried, the real one and the one as typed.
 */
export async function backupFolderIn(
  shared: string,
  backup: string,
): Promise<string[]> {
  const found: string[] = [];
  const [realShared, realBackup] = await Promise.all([
    realPathOf(shared),
    realPathOf(backup),
  ]);
  for (const [root, folder] of [
    [realShared, realBackup],
    [resolve(shared), resolve(backup)],
  ] as const) {
    if (isInside(root, folder)) found.push('');
    else if (isInside(folder, root))
      found.push(relative(root, folder).split(sep).join('/'));
  }
  return found;
}

/**
 * Refuses a backup folder that is not a full path to a folder that is
 * there, or that overlaps one of the `shared` folders.
 */
export async function checkFolder(
  folder: string,
  shared: readonly string[] = [],
): Promise<void> {
  if (!isAbsolute(folder)) {
    throw new RpcError('bad_request', 'Choose a full folder path.');
  }
  const info = await stat(folder).catch(() => undefined);
  if (!info?.isDirectory()) {
    throw new RpcError('bad_request', 'That folder does not exist.');
  }
  for (const path of shared)
    if (await foldersOverlap(folder, path))
      throw new RpcError('bad_request', OVERLAP_PROBLEM);
}

/** Why the backup folder could not be read. */
export function readProblem(error: unknown): string {
  return `Could not read the backup folder: ${folderProblem(error)}`;
}

/** What went wrong with a folder or file, in words a user can act on. */
export function folderProblem(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  switch (code) {
    case 'ENOENT':
      return 'the backup folder is missing or offline.';
    case 'EACCES':
    case 'EPERM':
      return 'Ariadne may not write to the backup folder.';
    case 'ENOSPC':
      return 'the backup folder is full.';
    default:
      return error instanceof Error ? error.message : String(error);
  }
}
