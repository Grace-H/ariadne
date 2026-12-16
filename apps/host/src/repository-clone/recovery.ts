import type { RepositoryClone } from '@ariadne/contracts';
import { access } from 'node:fs/promises';
import type { LedgerEntry } from './ledger.ts';
import { interruptedProblem, type CloneProblem } from './problems.ts';
import { CloneFailure, cleanUp, isStagingFolder } from './staging.ts';

/** What finishing a stopped clone needs from the host. */
export interface RecoveryDeps {
  ledger: {
    save: (entry: LedgerEntry) => void;
    remove: (id: string) => void;
  };
  /** Whether the project is still there. */
  hasProject: (projectId: string) => boolean;
  /** Links the finished folder to its project; throws a `CloneFailure`. */
  link: (clone: RepositoryClone) => void;
}

/**
 * Finishes one clone a stop cut short (#1202). One that was still writing
 * has its staging folder removed (only a folder a clone makes, whatever the
 * record says) and shows as interrupted. One that had moved in is linked,
 * so nothing is left half linked, and is done. Answers the clone to list,
 * or null when its project is gone and nothing is left to tell.
 */
export async function recoverClone(
  { ledger, hasProject, link }: RecoveryDeps,
  { clone, staging, setup }: LedgerEntry,
): Promise<RepositoryClone | null> {
  if (clone.state !== 'cloning') return clone;
  const { movedIn, left } = await settle(clone.folder, staging);
  clone.endedAt = new Date().toISOString();
  const fail = (problem: NonNullable<RepositoryClone['problem']>) => {
    Object.assign(clone, { state: 'failed', problem });
    ledger.save({ clone, staging: null, setup });
    return clone;
  };
  if (!hasProject(clone.projectId)) {
    // Its project is gone: nothing to tell, unless a folder couldn't go.
    if (left !== null) return fail(left);
    ledger.remove(clone.id);
    return null;
  }
  if (!movedIn || !(await exists(clone.folder)))
    return fail(left ?? interruptedProblem(clone.name));
  try {
    link(clone);
  } catch (error) {
    return fail(
      error instanceof CloneFailure
        ? error.problem
        : { kind: 'failed', message: String(error) },
    );
  }
  clone.state = 'done';
  if (setup)
    clone.warning = `Ariadne stopped before ${clone.name} was set up: it is cloned and linked, and each run's copy is set up when it starts.`;
  ledger.remove(clone.id);
  return clone;
}

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

/**
 * What a stop left of a clone's staging folder: removed when it is a clone's
 * own, or already moved in (stopped between the move and the next save,
 * so the staging folder is gone and the finished clone sits in its place).
 */
async function settle(
  folder: string,
  staging: string | null,
): Promise<{ movedIn: boolean; left: CloneProblem | null }> {
  if (staging === null) return { movedIn: true, left: null };
  if (!isStagingFolder(staging, folder)) return { movedIn: false, left: null };
  if (!(await exists(staging)))
    return { movedIn: await exists(folder), left: null };
  return { movedIn: false, left: await cleanUp(staging) };
}
