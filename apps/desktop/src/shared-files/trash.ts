import { z } from 'zod';

/** What moving a Delete's files to the trash needs from the host and the computer. */
export interface TrashSharedDeps {
  /**
   * The paths a Delete hid, once; none for a token undone or taken. `changed`
   * are ones the host kept back: another file or folder took their name.
   */
  take: (token: string) => Promise<{ paths: string[]; changed: string[] }>;
  /** Moves one file or folder to the system trash. */
  trashItem: (path: string) => Promise<void>;
  /** Shows the files the trash refused again. */
  failed: (paths: string[]) => Promise<void>;
}

const Token = z.uuid();

/**
 * Moves the files of a Delete from a project's shared folder to the system
 * trash. Only paths the host hid for that token are moved, so a window
 * can't send any other file to the trash. Files the trash refuses (a
 * network drive without one) are shown again, and the error names them. So
 * are files that changed or were replaced since Delete was chosen, which
 * the host keeps back.
 */
export async function trashSharedFiles(
  token: unknown,
  deps: TrashSharedDeps,
): Promise<void> {
  const parsed = Token.safeParse(token);
  if (!parsed.success) throw new Error('Not a delete of shared files');
  const { paths, changed } = await deps.take(parsed.data);
  const refused: string[] = [];
  for (const path of paths) {
    try {
      await deps.trashItem(path);
    } catch {
      refused.push(path);
    }
  }
  const notes: string[] = [];
  if (changed.length > 0)
    notes.push(
      `${namesOf(changed)} changed since you deleted ${changed.length === 1 ? 'it' : 'them'}, so ${stays(changed)} in the shared folder.`,
    );
  if (refused.length > 0) {
    await deps.failed(refused);
    notes.push(
      `The system trash refused ${namesOf(refused)}, so ${stays(refused)} in the shared folder.`,
    );
  }
  if (notes.length > 0) throw new Error(notes.join(' '));
}

function namesOf(paths: readonly string[]): string {
  return paths.map((path) => path.split(/[\\/]/).pop()).join(', ');
}

function stays(paths: readonly string[]): string {
  return paths.length === 1 ? 'it stays' : 'they stay';
}
