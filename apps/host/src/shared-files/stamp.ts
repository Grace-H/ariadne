import { lstat } from 'node:fs/promises';

/**
 * What a file or folder looks like: its kind, its place on the disk, its
 * size and its time of change. Two stamps of one path are equal while it is
 * still the same item, untouched; a file put in its name, or a folder, has
 * another one. Undefined when nothing is there. A link is stamped itself.
 */
export async function stampOf(path: string): Promise<string | undefined> {
  const info = await lstat(path, { bigint: true }).catch(() => undefined);
  if (!info) return undefined;
  const kind = info.isSymbolicLink() ? 'l' : info.isDirectory() ? 'd' : 'f';
  return `${kind}:${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}`;
}
