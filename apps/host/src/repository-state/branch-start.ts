import { DEFAULT_BRANCH_START, type BranchStart } from '@ariadne/contracts';
import { and, eq } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { repositoryBranchStarts } from '../db/project-context-schema.ts';
import { run } from '../git.ts';

/** Where new branches start in the repository at `root` of project `projectId`. */
export function branchStartOf(
  db: Pick<WorkspaceDb, 'select'>,
  projectId: string,
  root: string,
): BranchStart {
  return (
    db
      .select({ start: repositoryBranchStarts.start })
      .from(repositoryBranchStarts)
      .where(
        and(
          eq(repositoryBranchStarts.projectId, projectId),
          eq(repositoryBranchStarts.root, root),
        ),
      )
      .get()?.start ?? DEFAULT_BRANCH_START
  );
}

export function setBranchStart(
  db: Pick<WorkspaceDb, 'insert'>,
  projectId: string,
  root: string,
  start: BranchStart,
): void {
  db.insert(repositoryBranchStarts)
    .values({ projectId, root, start })
    .onConflictDoUpdate({
      target: [repositoryBranchStarts.projectId, repositoryBranchStarts.root],
      set: { start },
    })
    .run();
}

const git = (cwd: string, ...args: string[]) => run('git', args, cwd);

/** Whether `ref` names a commit in the repository at `root`. */
const exists = (root: string, ref: string) =>
  git(root, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`).then(
    (out) => out.trim() || undefined,
    () => undefined,
  );

/**
 * The repository's default branch: the one the remote names (`origin/HEAD`),
 * else `fallback` (the one recorded when Ariadne cloned it), else `main` or
 * `master` if the repository has one. Null when none is known.
 */
export async function defaultBranchOf(
  root: string,
  fallback?: string | null,
): Promise<string | null> {
  const said = await git(
    root,
    'symbolic-ref',
    '--short',
    '-q',
    'refs/remotes/origin/HEAD',
  ).then(
    (out) => out.trim(),
    () => '',
  );
  if (said.startsWith('origin/') && said.length > 'origin/'.length)
    return said.slice('origin/'.length);
  for (const name of [fallback, 'main', 'master']) {
    if (!name) continue;
    if (
      (await exists(root, `refs/heads/${name}`)) ||
      (await exists(root, `refs/remotes/origin/${name}`))
    )
      return name;
  }
  return null;
}

/** Where a new branch starts: a commit, and the branch it is the tip of. */
export interface StartPoint {
  commit: string;
  branch: string | null;
}

/**
 * The commit a queued run's branch starts at. For `current`, or when no
 * default branch is known, the checked-out commit. For `default`, the
 * default branch's tip: the newer of its local branch and its copy from the
 * remote (a local branch with commits not pushed yet is kept, a stale one
 * is not used), so work does not build on whatever branch was left checked
 * out.
 */
export async function startPointFor(
  start: BranchStart,
  repository: { root: string; head: string; branch: string | null },
  recordedDefault?: string | null,
): Promise<StartPoint> {
  const current = { commit: repository.head, branch: repository.branch };
  if (start === 'current') return current;
  const name = await defaultBranchOf(repository.root, recordedDefault);
  if (name === null) return current;
  const local = await exists(repository.root, `refs/heads/${name}`);
  const remote = await exists(repository.root, `refs/remotes/origin/${name}`);
  if (local !== undefined && remote !== undefined && local !== remote) {
    // The local branch wins only when it is ahead of the remote's.
    const ahead = await git(
      repository.root,
      'merge-base',
      '--is-ancestor',
      remote,
      local,
    ).then(
      () => true,
      () => false,
    );
    return { commit: ahead ? local : remote, branch: name };
  }
  const commit = local ?? remote;
  return commit === undefined ? current : { commit, branch: name };
}
