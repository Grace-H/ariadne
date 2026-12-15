import {
  MISSING_RUN_FOLDER,
  isArchived,
  type AgentRun,
  type Project,
} from '@ariadne/contracts';
import {
  folderExists,
  isInside,
  normalizeFolder,
  type ProjectStore,
} from '../../projects.ts';
import type { SharedFolders } from '../../project-context/shared-folder.ts';
import type { RunRow, RunRecords } from '../records/records.ts';
import { RunError } from '../run-error.ts';

/** Why an archived project starts no runs, and what to do. */
const ARCHIVED_PROJECT =
  'This project is archived. Restore it in Projects to run agents in it.';

/** Throws when project `id` is archived: agents don't work in those. */
export function refuseArchived(
  projects: Pick<ProjectStore, 'get'>,
  id: string | null,
): void {
  if (id !== null) activeProject(projects, id);
}

/** Project `id`, unless it is archived: agents don't work in those. */
function activeProject(
  projects: Pick<ProjectStore, 'get'>,
  id: string,
): Project {
  const project = projects.get(id);
  if (isArchived(project)) throw new RunError(ARCHIVED_PROJECT);
  return project;
}

/** What runs need of shared folders: where each is, and a fresh look. */
export type RunShared = Pick<SharedFolders, 'pathOf' | 'check'>;

/** For runs made without shared folders (tests). */
export const NO_SHARED: RunShared & Pick<SharedFolders, 'forRun'> = {
  pathOf: () => null,
  check: () => Promise.resolve(),
  forRun: () => undefined,
};

/**
 * The folders a run in `project` may work in: its linked folders, or its
 * shared folder when it links none (#1181).
 */
function workFolders(project: Project, shared: RunShared): string[] {
  const linked = project.folders.map((folder) => folder.path);
  if (linked.length > 0) return linked;
  const path = shared.pathOf(project.id);
  return path === null ? [] : [path];
}

/**
 * The folder a new run works in: the one asked for, or the project's only
 * one, which for a project with no linked folder is its shared folder.
 * Looks again whether the shared folder is there, for the run's start.
 */
export async function folderFor(
  projects: Pick<ProjectStore, 'get'>,
  projectId: string,
  asked?: string,
  shared: RunShared = NO_SHARED,
): Promise<string> {
  const project = activeProject(projects, projectId);
  const folders = workFolders(project, shared);
  let folder: string;
  if (asked !== undefined) {
    folder = normalizeFolder(asked);
    if (!folders.some((linked) => isInside(folder, linked)))
      throw new RunError('That folder is not linked to this project');
  } else if (folders.length === 1) {
    folder = folders[0]!;
  } else if (folders.length === 0) {
    throw new RunError(
      'Link a folder to this project, or give it a shared folder, first',
    );
  } else {
    throw new RunError("Pick one of the project's folders");
  }
  const [there] = await Promise.all([
    folderExists(folder),
    shared.check(projectId),
  ]);
  if (!there) throw new RunError(`The folder ${folder} is not there`);
  return folder;
}

/**
 * A run resumes only where it may still work: a linked folder (or the
 * shared folder of a project with none) that is there. Looks again whether
 * the shared folder is there, for the run's start.
 */
export async function checkFolder(
  projects: Pick<ProjectStore, 'get'>,
  row: RunRow,
  shared: RunShared = NO_SHARED,
): Promise<void> {
  if (!(await folderExists(row.folder)))
    throw new RunError(MISSING_RUN_FOLDER, 'run_folder_missing');
  if (row.projectId !== null) {
    const folders = workFolders(activeProject(projects, row.projectId), shared);
    if (!folders.some((folder) => isInside(row.folder, folder)))
      throw new RunError('That folder is no longer linked to the project');
    await shared.check(row.projectId);
  }
}

const WORKTREE_TEXT =
  'This run still has a working copy on disk. Remove the working copy first, then remove the run.';

/** Repair or remove a run only while its saved folder is missing. */
export class RunFolders {
  readonly #records: RunRecords;
  readonly #projects: ProjectStore;
  readonly #shared: RunShared;
  readonly #busy: (id: string) => boolean;

  constructor(
    records: RunRecords,
    projects: ProjectStore,
    shared: RunShared,
    busy: (id: string) => boolean,
  ) {
    this.#records = records;
    this.#projects = projects;
    this.#shared = shared;
    this.#busy = busy;
  }

  missing(id: string): Promise<boolean> {
    return folderExists(this.#records.require(id).folder).then(
      (there) => !there,
    );
  }

  /** Recheck after the picker or confirmation: another window may have repaired or resumed it. */
  #idleRun(id: string, previous: string) {
    const row = this.#records.require(id);
    if (row.folder !== previous)
      throw new RunError('This run’s folder has changed.');
    if (row.status === 'queued' || this.#busy(id))
      throw new RunError('Stop the run first.');
    return row;
  }

  async find(id: string, previous: string, path: string): Promise<AgentRun> {
    const folder = normalizeFolder(path);
    const [missing, there] = await Promise.all([
      this.missing(id),
      folderExists(folder),
    ]);
    const { projectId } = this.#idleRun(id, previous);
    if (!there) throw new RunError('Choose a folder that still exists.');
    if (!missing && previous !== folder)
      throw new RunError('This run’s folder is back.');
    if (projectId !== null) {
      const folders = workFolders(this.#projects.get(projectId), this.#shared);
      if (!folders.some((linked) => isInside(folder, linked)))
        this.#projects.addFolder(projectId, folder);
    }
    this.#records.update(id, { folder });
    return this.#records.announce(id);
  }

  async removeMissing(id: string, previous: string): Promise<void> {
    if (!(await this.missing(id)))
      throw new RunError('This run’s folder is back.');
    const row = this.#idleRun(id, previous);
    // Its copy and branch would stay on disk with nothing pointing at them.
    if (row.worktree !== null) throw new RunError(WORKTREE_TEXT);
    this.#records.remove(id);
  }
}
