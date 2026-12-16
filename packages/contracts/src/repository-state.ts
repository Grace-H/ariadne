import { z } from 'zod';
import { MAX_BRANCH_CHARS } from './project-workspace.ts';
import { FolderPath, MAX_PROJECT_FOLDERS, ProjectId } from './projects.ts';
import {
  CopyPath,
  MAX_COPY_FILES,
  RepositorySetup,
  SetupCommand,
  SetupResult,
} from './repository-setup.ts';

/*
 * A linked repository's state, and where new branches start (epic #896,
 * #1080): the branch checked out, the default branch, how far behind or
 * ahead of the remote it is, what is not committed, and **Fetch**.
 */

/**
 * Where a queued run's new branch starts:
 * - `default`: from the repository's default branch (the remote's, or the
 *   local one), so the run does not build on whatever branch the user left
 *   checked out. A repository with no default branch known starts from
 *   the checked-out one.
 * - `current`: from the branch checked out in the linked folder.
 */
export const BranchStart = z.enum(['default', 'current']);
export type BranchStart = z.infer<typeof BranchStart>;

/** What a project does when it has no answer of its own. */
export const DEFAULT_BRANCH_START: BranchStart = 'default';

/**
 * One repository of a project as it is on disk now. A folder linked but not
 * on this computer has `missing` set and nothing else known.
 */
export const RepositoryState = z.object({
  /** The repository's top folder, as Git prints it. */
  root: FolderPath,
  /** The linked folders in it, as the project lists them. */
  folders: z.array(FolderPath).max(MAX_PROJECT_FOLDERS),
  name: z.string().max(300),
  /** The branch checked out; null when HEAD is detached. */
  branch: z.string().max(MAX_BRANCH_CHARS).nullable(),
  /** The remote's default branch (or the local one); null when none is known. */
  defaultBranch: z.string().max(MAX_BRANCH_CHARS).nullable(),
  /**
   * What `ahead` and `behind` compare the checked-out branch with: its
   * upstream, else the default branch's remote copy. Null for none.
   */
  comparedWith: z.string().max(MAX_BRANCH_CHARS).nullable(),
  ahead: z.number().int().min(0),
  behind: z.number().int().min(0),
  /** Files with changes that are not committed (untracked ones included). */
  changes: z.number().int().min(0),
  /** The repository has a remote to fetch from. */
  remote: z.boolean(),
  /** When it was last fetched from its remote, if ever. */
  fetchedAt: z.iso.datetime().nullable(),
  branchStart: BranchStart,
  /** How its copies are set up before an agent starts (#1081). */
  setup: RepositorySetup,
});
export type RepositoryState = z.infer<typeof RepositoryState>;

/** Most names of one kind a repository's brings list. */
export const MAX_BRINGS = 30;

const BringName = z.string().max(100);

/** What one repository brings that agents pick up by themselves. */
export const RepositoryBrings = z.object({
  /** The repository's top folder, as `RepositoryState.root`. */
  root: FolderPath,
  name: z.string().max(300),
  /** The MCP servers its `.mcp.json` names. */
  mcpServers: z.array(BringName).max(MAX_BRINGS),
  /** Its skills (folders with a `SKILL.md`). */
  skills: z.array(BringName).max(MAX_BRINGS),
  /** The hook events its Claude Code settings run commands for. */
  hooks: z.array(BringName).max(MAX_BRINGS),
});
export type RepositoryBrings = z.infer<typeof RepositoryBrings>;

export const ProjectRepositoryBrings = z.object({
  projectId: ProjectId,
  repositories: z.array(RepositoryBrings).max(MAX_PROJECT_FOLDERS),
});
export type ProjectRepositoryBrings = z.infer<typeof ProjectRepositoryBrings>;

export const ProjectRepositoryStates = z.object({
  projectId: ProjectId,
  repositories: z.array(RepositoryState).max(MAX_PROJECT_FOLDERS),
  /** Whether Git is installed: without it no folder reads as a repository. */
  git: z.boolean(),
});
export type ProjectRepositoryStates = z.infer<typeof ProjectRepositoryStates>;

export const RepositoryStateMethods = {
  /**
   * The state of each repository the project's linked folders are in,
   * read afresh (branches change outside Ariadne). Folders that are not on
   * this computer or not in a repository are left out.
   */
  'repositories.state': {
    params: z.object({ projectId: ProjectId }),
    result: ProjectRepositoryStates,
  },
  /**
   * Fetches the repository at `root` from its remote as the project's
   * identity, then answers its new state. Nothing in the working folder
   * changes.
   */
  'repositories.fetch': {
    params: z.object({ projectId: ProjectId, root: FolderPath }),
    result: ProjectRepositoryStates,
  },
  /** Sets where new branches start for the repository at `root`. */
  'repositories.setBranchStart': {
    params: z.object({
      projectId: ProjectId,
      root: FolderPath,
      start: BranchStart,
    }),
    result: ProjectRepositoryStates,
  },
  /**
   * Sets the repository's setup command (null for none) and the files
   * copied into each run's copy.
   */
  'repositories.setSetup': {
    params: z.object({
      projectId: ProjectId,
      root: FolderPath,
      // What is left out stays as it is, so two quick edits don't undo each other.
      command: SetupCommand.nullable().optional(),
      copy: z.array(CopyPath).max(MAX_COPY_FILES).optional(),
    }),
    result: ProjectRepositoryStates,
  },
  /**
   * Runs the repository's setup command in its linked folder now, and
   * answers what it printed. Another run of it waits for this one.
   */
  'repositories.runSetup': {
    params: z.object({ projectId: ProjectId, root: FolderPath }),
    result: SetupResult,
  },
  /**
   * What each linked repository brings that agents working in it pick up
   * by themselves: MCP servers, skills and hooks (#1083). Names only, read
   * from its files; nothing is run or approved here.
   */
  'repositories.brings': {
    params: z.object({ projectId: ProjectId }),
    result: ProjectRepositoryBrings,
  },
} as const;

export const RepositoryStateEvents = [
  /**
   * A repository's state changed through Ariadne (fetched, or where new
   * branches start): windows read it again for the project.
   */
  z.object({
    type: z.literal('event'),
    event: z.literal('repositories.state'),
    data: z.object({ projectId: ProjectId }),
  }),
] as const;
