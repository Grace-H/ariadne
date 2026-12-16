import {
  cloneAddress,
  CLONES_PARENT,
  isArchived,
  MAX_LISTED_CLONES,
  MAX_PROJECT_FOLDERS,
  type CloneAddress,
  type CloneTarget,
  type RepositoryClone,
} from '@ariadne/contracts';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { Env } from '../ai/sign-in-folder.ts';
import { findProgram, runProgram } from '../git.ts';
import type { IdentityStore } from '../identities/store.ts';
import { isInside, normalizeFolder, type ProjectStore } from '../projects.ts';
import { RpcError } from '../rpc.ts';
import { startGit, type GitProcess } from './git-process.ts';
import { cloneProblem, type CloneProblem } from './problems.ts';
import { readProgress } from './progress.ts';

/** The Git work a clone does, apart so tests can count on real Git. */
export interface CloneDeps {
  projects: Pick<ProjectStore, 'get' | 'linkClone'>;
  identities: Pick<IdentityStore, 'resolve' | 'setup'>;
  /** What Git gets over its environment to work as `identityId`. */
  gitEnvOf(identityId: string): Env;
  /** Tells every window the list changed. */
  changed(clones: RepositoryClone[]): void;
  /**
   * Sets up a repository that was cloned and linked (#1081): runs its
   * setup command, or the one its lock file suggests. Answers a warning for
   * a clone that is whole but whose setup failed or was stopped, else null.
   */
  setUp?(
    clone: Pick<RepositoryClone, 'projectId' | 'folder'>,
    signal: AbortSignal,
  ): Promise<string | null>;
  /** Counts the clone as work an update waits for; call the answer when it ends. */
  begin(): () => void;
  /** Where new clones go; `~/Code` when left out. */
  codeFolder?: string | undefined;
  /** Transports Git may use beside https, http and ssh (`file` in tests). */
  extraProtocols?: readonly string[] | undefined;
  /** Least time between two progress events; 250 ms when left out. */
  progressEveryMs?: number | undefined;
}

/** What a folder holds before a clone goes in it. */
type FolderBefore = 'missing' | 'empty' | 'taken';

/**
 * A clone working now: what stops it, and where it writes. Git writes into
 * `staging`, a folder only this clone made beside the destination, and the
 * destination gets it only when it is still missing or empty (#1409).
 */
interface Working {
  process: GitProcess | undefined;
  cancelled: boolean;
  /** The folder Git writes into; `undefined` once it is the destination. */
  staging: string | undefined;
  /** Run the repository's setup once it is linked. */
  setup: boolean;
  /** Stops the setup step. */
  readonly abort: AbortController;
  done: Promise<void>;
}

/** The step a clone failed at, with what to tell the user. */
class CloneFailure extends Error {
  readonly problem: CloneProblem;
  constructor(problem: CloneProblem) {
    super(problem.message);
    this.problem = problem;
  }
}

/**
 * Clones repositories into projects (#1199): one Git process per clone, as
 * the project's identity, with its progress told to every window. A clone
 * writes into a staging folder beside its destination. One that fails or is
 * cancelled removes that folder and nothing else, so a file someone puts in
 * the destination meanwhile stays; one that works is linked to its project with its
 * address and default branch. Large files (Git LFS) come after the
 * checkout, so their progress shows on its own.
 */
export class RepositoryCloner {
  readonly #deps: CloneDeps;
  /** Newest first. */
  #clones: RepositoryClone[] = [];
  readonly #working = new Map<string, Working>();
  /** Folders a clone is going into, held from the first line of `start`. */
  readonly #reserved = new Set<string>();
  #lastTold = 0;
  #toldLater: NodeJS.Timeout | undefined;
  #closed = false;

  constructor(deps: CloneDeps) {
    this.#deps = deps;
  }

  list(): RepositoryClone[] {
    return this.#clones.map((clone) => ({ ...clone }));
  }

  /** Where a clone of `name` would go: `~/Code/<name>` or under `parent`, at a free name. */
  async target(
    projectId: string,
    name: string,
    parent?: string,
  ): Promise<CloneTarget> {
    const project = this.#deps.projects.get(projectId);
    const identity = this.#deps.identities.resolve(project.identityId);
    if (basename(name) !== name || /^\.*$/.test(name))
      throw new RpcError('bad_request', 'That is not a folder name');
    const base =
      parent === undefined ? this.#codeFolder() : normalizeFolder(parent);
    let folder = join(base, name);
    let taken = (await folderBefore(folder)) === 'taken';
    for (let n = 2; taken && n <= 50; n++) {
      const next = join(base, `${name}-${n}`);
      if ((await folderBefore(next)) !== 'taken') {
        folder = next;
        taken = false;
      }
    }
    return {
      folder,
      taken,
      identityName: identity.name,
      github: identity.git.github,
    };
  }

  /** Starts a clone; answers at once, and the list follows its progress. */
  async start(
    projectId: string,
    address: string,
    folderAsked: string,
    {
      replaces: replacesAsked,
      setup = false,
    }: { replaces?: string | undefined; setup?: boolean | undefined } = {},
  ): Promise<RepositoryClone> {
    if (this.#closed) throw new RpcError('bad_request', 'Ariadne is closing');
    const project = this.#deps.projects.get(projectId);
    if (isArchived(project))
      throw new RpcError('bad_request', 'Restore the project first');
    const parsed = cloneAddress(address);
    if (typeof parsed === 'string') throw new RpcError('bad_request', parsed);
    const folder = normalizeFolder(folderAsked);
    const replaces =
      replacesAsked === undefined ? null : normalizeFolder(replacesAsked);
    if (
      replaces !== null &&
      !project.folders.some((linked) => linked.path === replaces)
    )
      throw new RpcError('bad_request', 'That folder is not linked any more');
    if (
      project.folders.length >= MAX_PROJECT_FOLDERS &&
      !project.folders.some((linked) => linked.path === folder)
    )
      throw new RpcError(
        'bad_request',
        `A project can link at most ${MAX_PROJECT_FOLDERS} folders: unlink one first`,
      );
    // Held before any await, so two starts can't share a folder.
    if (
      [...this.#reserved].some(
        (held) => isInside(folder, held) || isInside(held, folder),
      )
    )
      throw new RpcError(
        'bad_request',
        'Another clone is going into that folder already',
      );
    this.#reserved.add(folder);
    let staging: string;
    try {
      staging = await stageFolder(folder);
    } catch (error) {
      this.#reserved.delete(folder);
      throw error;
    }
    const identity = this.#deps.identities.resolve(project.identityId);
    const clone: RepositoryClone = {
      id: randomUUID(),
      projectId,
      url: parsed.url,
      name: parsed.name,
      folder,
      replaces,
      identityName: identity.name,
      identityId: identity.id,
      state: 'cloning',
      phase: 'starting',
      percent: null,
      detail: '',
      defaultBranch: null,
      problem: null,
      warning: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
    };
    this.#clones = [clone, ...this.#clones];
    this.#trim();
    const working: Working = {
      process: undefined,
      cancelled: false,
      staging,
      setup,
      abort: new AbortController(),
      done: Promise.resolve(),
    };
    this.#working.set(clone.id, working);
    const end = this.#deps.begin();
    working.done = this.#run(clone, parsed, working, staging).finally(end);
    this.#tell(true);
    return { ...clone };
  }

  /** Stops a clone and waits until what it wrote is gone. */
  async cancel(id: string): Promise<RepositoryClone> {
    const clone = this.#find(id);
    const working = this.#working.get(id);
    if (working) {
      working.cancelled = true;
      working.process?.stop();
      working.abort.abort();
      await working.done;
    }
    return { ...clone };
  }

  /** Takes a clone that ended out of the list. */
  dismiss(id: string): void {
    const clone = this.#find(id);
    if (clone.state === 'cloning')
      throw new RpcError('bad_request', 'Cancel the clone first');
    this.#clones = this.#clones.filter((each) => each.id !== id);
    this.#tell(true);
  }

  /** Cancels every clone, cleaning up after each, as the host stops. */
  async close(): Promise<void> {
    this.#closed = true;
    clearTimeout(this.#toldLater);
    await Promise.all([...this.#working.keys()].map((id) => this.cancel(id)));
  }

  async #run(
    clone: RepositoryClone,
    address: CloneAddress,
    working: Working,
    staging: string,
  ): Promise<void> {
    const context = {
      name: address.name,
      host: address.host,
      folder: clone.folder,
      identityName: clone.identityName,
    };
    try {
      const program = await findProgram('git');
      if (program === undefined) throw new CloneFailure(NO_GIT);
      const env = this.#envOf(clone.identityId);
      const git = (args: string[], cwd: string, overlay: Env = env) =>
        this.#git(clone, working, { program, args, cwd, overlay }, context);
      await git(['clone', '--progress', '--', clone.url, staging], tmpdir(), {
        ...env,
        GIT_LFS_SKIP_SMUDGE: '1',
      });
      const quick = (...args: string[]) =>
        runProgram(program, args, staging, { overlay: env });
      clone.warning = await this.#largeFiles(clone, quick, (args) =>
        git(args, staging),
      );
      this.#move(clone, { phase: 'linking', percent: null, detail: '' });
      clone.defaultBranch = await defaultBranch(quick);
      // Once it is moved in, a late cancel comes too late: the clone is whole.
      if (working.cancelled) throw new Error('cancelled');
      await publish(staging, clone);
      working.staging = undefined;
      this.#link(clone);
      if (working.setup && this.#deps.setUp) await this.#setUp(clone, working);
      clone.state = 'done';
    } catch (error) {
      // Clean up before the clone shows as ended, so what a reader sees
      // then is final: no staging folder is left beside the destination.
      const left =
        working.staging === undefined ? null : await cleanUp(working.staging);
      clone.state = working.cancelled ? 'cancelled' : 'failed';
      if (!working.cancelled)
        clone.problem =
          error instanceof CloneFailure
            ? error.problem
            : { kind: 'failed', message: `The clone failed: ${String(error)}` };
      if (left !== null) clone.problem = left;
    } finally {
      clone.endedAt = new Date().toISOString();
      this.#working.delete(clone.id);
      this.#reserved.delete(clone.folder);
      this.#tell(true);
    }
  }

  /** Runs one Git command of the clone, following its progress. */
  async #git(
    clone: RepositoryClone,
    working: Working,
    run: { program: string; args: string[]; cwd: string; overlay: Env },
    context: Parameters<typeof cloneProblem>[1],
  ): Promise<void> {
    if (working.cancelled) throw new Error('cancelled');
    const process = startGit(run.args, {
      program: run.program,
      cwd: run.cwd,
      overlay: run.overlay,
      onLine: (line) => {
        const progress = readProgress(line);
        if (progress) this.#move(clone, progress);
      },
    });
    working.process = process;
    const { code, output } = await process.ended;
    working.process = undefined;
    if (cancelled(working)) throw new Error('cancelled');
    if (code !== 0) throw new CloneFailure(cloneProblem(output, context));
  }

  /**
   * Fetches the repository's Git LFS files, if it has any. Without Git LFS
   * the clone still works, with a warning: its large files are pointers.
   */
  async #largeFiles(
    clone: RepositoryClone,
    quick: Quick,
    git: (args: string[]) => Promise<void>,
  ): Promise<string | null> {
    const lfs = 'filter=lfs';
    if (
      !(await succeeds(
        quick,
        'grep',
        '-q',
        '-I',
        '-e',
        lfs,
        'HEAD',
        '--',
        ':(glob)**/.gitattributes',
      ))
    )
      return null;
    if (!(await succeeds(quick, 'lfs', 'version')))
      return `${clone.name} keeps its large files in Git LFS, which is not installed: they are small placeholders for now. Install Git LFS, then run git lfs pull in the folder.`;
    this.#move(clone, { phase: 'lfs', percent: null, detail: '' });
    await git(['lfs', 'install', '--local']);
    await git(['lfs', 'pull']);
    return null;
  }

  /** Runs the repository's setup; a failure is a warning, the clone is whole. */
  async #setUp(clone: RepositoryClone, working: Working): Promise<void> {
    this.#move(clone, { phase: 'setup', percent: null, detail: '' });
    let warning: string | null;
    try {
      warning = await this.#deps.setUp!(clone, working.abort.signal);
    } catch (error) {
      warning = `Setting up ${clone.name} failed: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (warning !== null)
      clone.warning = [clone.warning, warning]
        .filter((text) => text !== null)
        .join(' ');
  }

  /** Links the finished folder to its project; a deleted project keeps the folder. */
  #link(clone: RepositoryClone): void {
    try {
      this.#deps.projects.linkClone(
        clone.projectId,
        clone.folder,
        { url: clone.url, defaultBranch: clone.defaultBranch },
        clone.replaces ?? undefined,
      );
    } catch (error) {
      // The clone is whole: keep it, and say where it is.
      const why =
        error instanceof RpcError && error.message === 'Project not found'
          ? 'The project was deleted while the repository was cloning.'
          : `It couldn’t be linked to the project (${error instanceof Error ? error.message : String(error)}).`;
      throw new CloneFailure({
        kind: 'project',
        message: `${why} The repository is in ${clone.folder}: link it from Settings › Projects.`,
      });
    }
  }

  #move(
    clone: RepositoryClone,
    step: Pick<RepositoryClone, 'phase' | 'percent' | 'detail'>,
  ): void {
    const newPhase = step.phase !== clone.phase;
    Object.assign(clone, step);
    this.#tell(newPhase);
  }

  /** Tells the windows the list: at once, or within `progressEveryMs` for progress. */
  #tell(now: boolean): void {
    if (this.#closed && !now) return;
    const every = this.#deps.progressEveryMs ?? 250;
    const wait = this.#lastTold + every - Date.now();
    if (!now && wait > 0) {
      this.#toldLater ??= setTimeout(() => {
        this.#toldLater = undefined;
        this.#tell(true);
      }, wait);
      return;
    }
    clearTimeout(this.#toldLater);
    this.#toldLater = undefined;
    this.#lastTold = Date.now();
    this.#deps.changed(this.list());
  }

  /** Keeps every clone working and the newest that ended, up to the cap. */
  #trim(): void {
    let room = MAX_LISTED_CLONES - this.#working.size - 1;
    this.#clones = this.#clones.filter(
      (clone) => clone.state === 'cloning' || room-- > 0,
    );
  }

  #find(id: string): RepositoryClone {
    const clone = this.#clones.find((each) => each.id === id);
    if (!clone) throw new RpcError('bad_request', 'That clone is gone');
    return clone;
  }

  #codeFolder(): string {
    return this.#deps.codeFolder ?? join(homedir(), CLONES_PARENT);
  }

  #envOf(identityId: string): Env {
    const allowed = [
      'https',
      'http',
      'ssh',
      ...(this.#deps.extraProtocols ?? []),
    ];
    return {
      ...this.#deps.gitEnvOf(identityId),
      // Only these transports: never `ext::`, which runs a program.
      GIT_ALLOW_PROTOCOL: allowed.join(':'),
      GIT_LFS_FORCE_PROGRESS: '1',
    };
  }
}

/** Whether the clone was cancelled: read through a call, as it changes during an await. */
const cancelled = (working: Working): boolean => working.cancelled;

/** A short Git command in the new clone, answering what it printed. */
type Quick = (...args: string[]) => Promise<string>;

const NO_GIT: CloneProblem = {
  kind: 'no-git',
  message:
    'Git is not installed on this computer. Install Git, then try again.',
};

/** Whether a short Git command exits with 0. */
async function succeeds(quick: Quick, ...args: string[]): Promise<boolean> {
  try {
    await quick(...args);
    return true;
  } catch {
    return false;
  }
}

/** Whether `folder` is missing, an empty folder, or holds something. */
async function folderBefore(folder: string): Promise<FolderBefore> {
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
async function stageFolder(folder: string): Promise<string> {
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
async function publish(staging: string, clone: RepositoryClone): Promise<void> {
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
async function cleanUp(staging: string): Promise<CloneProblem | null> {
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

/** The branch the server named as its default, or the one checked out. */
async function defaultBranch(quick: Quick): Promise<string | null> {
  for (const [ref, prefix] of [
    ['refs/remotes/origin/HEAD', 'origin/'],
    ['HEAD', ''],
  ] as const) {
    try {
      const said = (await quick('symbolic-ref', '--short', '-q', ref)).trim();
      if (said.startsWith(prefix) && said.length > prefix.length)
        return said.slice(prefix.length).slice(0, 300);
    } catch {
      // No such reference: an empty repository, or a detached head.
    }
  }
  return null;
}
