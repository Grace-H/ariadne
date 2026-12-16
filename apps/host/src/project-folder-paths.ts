import { stat } from 'node:fs/promises';
import { isAbsolute, resolve, sep } from 'node:path';
import { ProjectError } from './project-status.ts';

/** How long a folder check may take before the folder counts as missing. */
const FOLDER_CHECK_MS = 3000;
/**
 * True when `path` is a folder that exists right now. Asynchronous and
 * capped, since a network share that is gone can block for a long time and
 * must never stall the host.
 */
export async function folderExists(path: string): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      stat(path).then(
        (info) => info.isDirectory(),
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), FOLDER_CHECK_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The folder path as stored: absolute on this machine, without `..` parts or
 * a trailing separator. Anything relative is refused, since it would depend
 * on where the host happened to start.
 */
export function normalizeFolder(path: string): string {
  const trimmed = path.trim();
  if (!isAbsolute(trimmed)) {
    throw new ProjectError('A linked folder needs a full path');
  }
  return resolve(trimmed);
}

/**
 * True when `path` is `folder` or lies inside it. Both are normalized. Case
 * is ignored on Windows and macOS, whose file systems usually ignore it too.
 */
export function isInside(
  path: string,
  folder: string,
  ignoreCase = process.platform === 'win32' || process.platform === 'darwin',
  separator: string = sep,
): boolean {
  // macOS often stores names decomposed (NFD); agents send them composed.
  const a = ignoreCase
    ? path.normalize('NFC').toLowerCase()
    : path.normalize('NFC');
  const b = ignoreCase
    ? folder.normalize('NFC').toLowerCase()
    : folder.normalize('NFC');
  if (a === b) return true;
  // A root such as `/` or `C:\` already ends with the separator.
  return a.startsWith(b.endsWith(separator) ? b : b + separator);
}
