import {
  copyPathProblem,
  MAX_COPY_FILE_BYTES,
  MAX_COPY_FILES,
} from '@ariadne/contracts';
import { copyFile, lstat, mkdir, readdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { isInside } from '../project-folder-paths.ts';
import { run } from '../git.ts';

/** Files Git ignores that people keep local and commonly want in a copy. */
const LIKELY = /^(\.env(\..+)?|\.npmrc|\.envrc|.*\.local(\..+)?)$/i;

/** Whether `path` (from `root`) is a file there that Git ignores. */
async function ignoredFiles(
  root: string,
  paths: string[],
): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  const found = await run(
    'git',
    [
      '--literal-pathspecs',
      'ls-files',
      '--others',
      '--ignored',
      '--exclude-standard',
      '-z',
      '--',
      ...paths,
    ],
    root,
  ).catch(() => '');
  return new Set(found.split('\0').filter((each) => each !== ''));
}

/**
 * Ignored files in the repository's top folder that look like local
 * settings (`.env`, `.env.local`, `.npmrc`), which a copy lacks because Git
 * doesn't carry them. Only the top folder and files under the size limit.
 */
export async function copyCandidates(
  root: string,
  already: readonly string[],
): Promise<string[]> {
  const names = await readdir(root).catch(() => [] as string[]);
  const likely = names.filter(
    (name) => LIKELY.test(name) && !already.includes(name),
  );
  const ignored = await ignoredFiles(root, likely);
  const result: string[] = [];
  for (const name of likely.sort()) {
    if (!ignored.has(name)) continue;
    const info = await lstat(join(root, name)).catch(() => undefined);
    if (info?.isFile() && info.size <= MAX_COPY_FILE_BYTES) result.push(name);
    if (result.length >= MAX_COPY_FILES) break;
  }
  return result;
}

/** What copying the chosen files into a copy did. */
export interface CopiedFiles {
  copied: string[];
  /** Files left out, each with why, in words for the run's stream. */
  skipped: { path: string; why: string }[];
}

/**
 * Copies each of `paths` (relative to `root`) into the same place in
 * `into`. Only regular files that Git ignores are copied, so a tracked file
 * (already in the copy, maybe at another version) and a link out of the
 * repository never are; files over the size limit are left out. A missing
 * file is skipped: not every checkout has every file.
 */
export async function copyIntoRunCopy(
  root: string,
  into: string,
  paths: readonly string[],
): Promise<CopiedFiles> {
  const result: CopiedFiles = { copied: [], skipped: [] };
  const wanted: string[] = [];
  for (const path of paths) {
    const problem = copyPathProblem(path);
    if (problem === null) wanted.push(path);
    else
      result.skipped.push({ path, why: 'it is not a path in the repository' });
  }
  const ignored = await ignoredFiles(
    root,
    wanted.map((path) => path.replaceAll('\\', '/')),
  );
  const realRoot = await realpath(root);
  const realInto = await realpath(into);
  for (const path of wanted) {
    const relative = path.replaceAll('\\', '/');
    const from = resolve(root, relative);
    const to = resolve(realInto, relative);
    const info = await lstat(from).catch(() => undefined);
    if (info === undefined) {
      result.skipped.push({ path, why: 'it is not in the repository' });
    } else if (!info.isFile()) {
      result.skipped.push({ path, why: 'it is not a plain file' });
    } else if (!ignored.has(relative)) {
      result.skipped.push({
        path,
        why: 'Git carries it already (it is not ignored)',
      });
    } else if (info.size > MAX_COPY_FILE_BYTES) {
      result.skipped.push({ path, why: 'it is over 1 MB' });
    } else if (
      !isInside(await realpath(from), realRoot) ||
      !isInside(to, realInto) ||
      (await leavesBy(realInto, dirname(to))) ||
      (await lstat(to).catch(() => undefined))?.isSymbolicLink() === true
    ) {
      result.skipped.push({ path, why: 'it is outside the repository' });
    } else {
      await mkdir(dirname(to), { recursive: true });
      await copyFile(from, to);
      result.copied.push(path);
    }
  }
  return result;
}

/**
 * Whether `folder`, or the closest folder of it that exists, is through a
 * link in the copy outside `base`: a repository can track a link, and a
 * file written through it would land elsewhere.
 */
async function leavesBy(base: string, folder: string): Promise<boolean> {
  let at = folder;
  for (;;) {
    const real = await realpath(at).catch(() => undefined);
    if (real !== undefined) return !isInside(real, base);
    const up = dirname(at);
    if (up === at) return true;
    at = up;
  }
}
