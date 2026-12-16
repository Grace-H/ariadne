import {
  MAX_BRANCH_CHARS,
  type Project,
  type ProjectRepositoryStates,
  type RepositoryState,
} from '@ariadne/contracts';
import { stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import type { WorkspaceDb } from '../db/index.ts';
import { findProgram, GitError, repositoryOf, run } from '../git.ts';
import { folderExists } from '../project-folder-paths.ts';
import { describeSetup } from '../repository-setup/store.ts';
import { branchStartOf, defaultBranchOf } from './branch-start.ts';

const git = (cwd: string, ...args: string[]) => run('git', args, cwd);
const cap = (text: string) => text.slice(0, MAX_BRANCH_CHARS);

/**
 * The repositories the project's linked folders are in, each looked at on
 * disk now: branch, default branch, how far it is from the remote and what
 * is not committed. Folders not on this computer or not in a repository
 * are left out. Each look is capped by Git's own timeout.
 */
export async function projectRepositoryStates(
  project: Project,
  db: Pick<WorkspaceDb, 'select'>,
): Promise<ProjectRepositoryStates> {
  const hasGit = (await findProgram('git')) !== undefined;
  if (!hasGit) return { projectId: project.id, repositories: [], git: false };
  const found = await Promise.all(
    project.folders.map(async (folder) => {
      if (!(await folderExists(folder.path))) return undefined;
      const repository = await repositoryOf(folder.path).catch(() => undefined);
      return repository && { folder, repository };
    }),
  );
  const byRoot = new Map<
    string,
    {
      repository: NonNullable<(typeof found)[number]>['repository'];
      folders: Project['folders'];
    }
  >();
  for (const each of found) {
    if (!each) continue;
    const known = byRoot.get(each.repository.root);
    if (known) known.folders = [...known.folders, each.folder];
    else
      byRoot.set(each.repository.root, {
        repository: each.repository,
        folders: [each.folder],
      });
  }
  const repositories = await Promise.all(
    [...byRoot].map(([root, { repository, folders }]) =>
      describe(root, repository.branch, folders, {
        start: branchStartOf(db, project.id, root),
        setup: describeSetup(db, project.id, root, folders[0]?.path ?? root),
      }),
    ),
  );
  return { projectId: project.id, repositories, git: true };
}

async function describe(
  root: string,
  branch: string | null,
  folders: Project['folders'],
  {
    start,
    setup,
  }: {
    start: RepositoryState['branchStart'];
    setup: Promise<RepositoryState['setup']>;
  },
): Promise<RepositoryState> {
  const defaultBranch = await defaultBranchOf(
    root,
    folders.find((folder) => folder.cloned?.defaultBranch)?.cloned
      ?.defaultBranch,
  );
  const [remotes, upstream, status, fetchedAt] = await Promise.all([
    git(root, 'remote').catch(() => ''),
    git(root, 'rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}').then(
      (out) => out.trim(),
      () => '',
    ),
    git(root, 'status', '--porcelain=v1', '--untracked-files=normal').catch(
      () => '',
    ),
    fetchTime(root),
  ]);
  const comparedWith =
    upstream !== ''
      ? upstream
      : defaultBranch !== null &&
          defaultBranch !== branch &&
          (await hasRef(root, `refs/remotes/origin/${defaultBranch}`))
        ? `origin/${defaultBranch}`
        : null;
  const { ahead, behind } =
    comparedWith === null
      ? { ahead: 0, behind: 0 }
      : await counts(root, comparedWith);
  return {
    root,
    folders: folders.map((folder) => folder.path),
    name: basename(root).slice(0, 300),
    branch: branch === null ? null : cap(branch),
    defaultBranch: defaultBranch === null ? null : cap(defaultBranch),
    comparedWith: comparedWith === null ? null : cap(comparedWith),
    ahead,
    behind,
    changes: status.split('\n').filter((line) => line.trim() !== '').length,
    remote: remotes.trim() !== '',
    fetchedAt,
    branchStart: start,
    setup: await setup,
  };
}

const hasRef = (root: string, ref: string) =>
  git(root, 'rev-parse', '--verify', '--quiet', ref).then(
    () => true,
    () => false,
  );

/** Commits `HEAD` has that `ref` hasn't, and the other way round. */
async function counts(
  root: string,
  ref: string,
): Promise<{ ahead: number; behind: number }> {
  try {
    const [ahead = 0, behind = 0] = (
      await git(root, 'rev-list', '--left-right', '--count', `HEAD...${ref}`)
    )
      .trim()
      .split(/\s+/)
      .map(Number);
    return {
      ahead: Number.isFinite(ahead) ? ahead : 0,
      behind: Number.isFinite(behind) ? behind : 0,
    };
  } catch (error) {
    if (error instanceof GitError) return { ahead: 0, behind: 0 };
    throw error;
  }
}

/** When Git last fetched in the repository, from the time of `FETCH_HEAD`. */
async function fetchTime(root: string): Promise<string | null> {
  try {
    const path = (
      await git(root, 'rev-parse', '--git-path', 'FETCH_HEAD')
    ).trim();
    return (await stat(resolve(root, path))).mtime.toISOString();
  } catch {
    return null;
  }
}
