import type { RepositoryClone } from '@ariadne/contracts';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { RpcError } from '../rpc.ts';
import type { CloneProblem } from './problems.ts';

/** What a folder holds before a clone goes in it. */
export type FolderBefore = 'missing' | 'empty' | 'taken';

/** The step a clone failed at, with what to tell the user. */
export class CloneFailure extends Error {
  readonly problem: CloneProblem;
  constructor(problem: CloneProblem) {
    super(problem.message);
    this.problem = problem;
  }
}

/** A folder only a clone makes: hidden, named `.<name>-<id>.ariadne-clone`. */
export const isStagingFolder = (path: string, folder: string): boolean =>
  /^\..+\.ariadne-clone$/.test(basename(path)) &&
  dirname(path) === dirname(folder);

/** Whether `folder` is missing, an empty folder, or holds something. */
export async function folderBefore(folder: string): Promise<FolderBefore> {
  try {
    return (await readdir(folder)).length === 0 ? 'empty' : 'taken';
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' ? 'missing' : 'taken';
  }
}

/**
 * Makes the folder a clone writes into: a new one beside `folder`, made
 * without `recursive` so it is proven the clone's own. Refuses a `folder`
 * that holds files; one that is missing or empty is fine.
 */
export async function stageFolder(folder: string): Promise<string> {
  if ((await folderBefore(folder)) === 'taken')
    throw new RpcError(
      'bad_request',
      `${folder} already holds files: pick another folder`,
    );
  await mkdir(dirname(folder), { recursive: true });
  const staging = join(
    dirname(folder),
    `.${basename(folder).slice(0, 100)}-${randomUUID().slice(0, 8)}.ariadne-clone`,
  );
  await mkdir(staging);
  return staging;
}

/**
 * Puts the finished clone in its folder, only if that is still missing or
 * empty: `rmdir` takes away an empty folder and refuses one with files in
 * it, so a file added meanwhile is never removed or covered.
 */
export async function publish(
  staging: string,
  clone: RepositoryClone,
): Promise<void> {
  const added = new CloneFailure({
    kind: 'folder',
    message: `Something was added to ${clone.folder} while ${clone.name} cloned, so Ariadne left it alone and dropped the clone. Pick another folder.`,
  });
  const isAdded = (error: unknown) =>
    ['ENOTEMPTY', 'EEXIST'].includes(
      (error as NodeJS.ErrnoException).code ?? '',
    );
  // Windows won't rename onto an existing folder; elsewhere `rename` itself
  // replaces an empty one and refuses a folder with files.
  const emptied = process.platform === 'win32';
  let removed = false;
  if (emptied)
    try {
      await rmdir(clone.folder);
      removed = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
        throw isAdded(error) ? added : error;
    }
  try {
    await rename(staging, clone.folder);
  } catch (error) {
    // Put the empty folder back that was there before.
    if (removed) await mkdir(clone.folder).catch(() => {});
    throw isAdded(error) ? added : error;
  }
}

/**
 * Takes away the staging folder, the only thing a clone wrote. Answers a
 * problem to show when it can't be removed, and where it is left.
 */
export async function cleanUp(staging: string): Promise<CloneProblem | null> {
  try {
    await rm(staging, { recursive: true, force: true, maxRetries: 5 });
    return null;
  } catch (error) {
    return {
      kind: 'folder',
      message: `Ariadne couldn’t remove what the clone wrote (${error instanceof Error ? error.message : String(error)}). Delete ${staging} yourself.`,
    };
  }
}
