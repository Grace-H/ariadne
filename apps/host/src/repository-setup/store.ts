import {
  CopyPath,
  type RepositorySetup,
  MAX_COPY_FILES,
} from '@ariadne/contracts';
import { and, eq } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { repositorySetups } from '../db/project-context-schema.ts';
import { copyCandidates } from './copy-files.ts';
import { suggestSetup } from './suggest.ts';

/** What the user chose for the repository at `root` of project `projectId`. */
export interface ChosenSetup {
  command: string | null;
  copy: string[];
}

const NONE: ChosenSetup = { command: null, copy: [] };

export function setupOf(
  db: Pick<WorkspaceDb, 'select'>,
  projectId: string,
  root: string,
): ChosenSetup {
  const row = db
    .select({ command: repositorySetups.command, copy: repositorySetups.copy })
    .from(repositorySetups)
    .where(
      and(
        eq(repositorySetups.projectId, projectId),
        eq(repositorySetups.root, root),
      ),
    )
    .get();
  if (!row) return NONE;
  // A list a newer build wrote may hold a path this one refuses: keep the good ones.
  const copy = (Array.isArray(row.copy) ? row.copy : [])
    .filter((path) => CopyPath.safeParse(path).success)
    .slice(0, MAX_COPY_FILES);
  return { command: row.command, copy };
}

export function setSetup(
  db: Pick<WorkspaceDb, 'insert' | 'delete'>,
  projectId: string,
  root: string,
  { command, copy }: ChosenSetup,
): void {
  if (command === null && copy.length === 0) {
    db.delete(repositorySetups)
      .where(
        and(
          eq(repositorySetups.projectId, projectId),
          eq(repositorySetups.root, root),
        ),
      )
      .run();
    return;
  }
  db.insert(repositorySetups)
    .values({ projectId, root, command, copy })
    .onConflictDoUpdate({
      target: [repositorySetups.projectId, repositorySetups.root],
      set: { command, copy },
    })
    .run();
}

/**
 * The repository's setup as the app shows it: the user's choice, what its
 * lock file suggests (looked for in `folder`, the linked folder) and the
 * ignored files that could be copied.
 */
export async function describeSetup(
  db: Pick<WorkspaceDb, 'select'>,
  projectId: string,
  root: string,
  folder: string,
): Promise<RepositorySetup> {
  const chosen = setupOf(db, projectId, root);
  const [suggested, candidates] = await Promise.all([
    suggestSetup(folder),
    copyCandidates(root, chosen.copy),
  ]);
  return { ...chosen, suggested, candidates };
}
