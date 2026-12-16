import { z } from 'zod';
import { AiChoice } from './models.ts';
import { LabelColor } from './colors.ts';
import { IdentityId } from './identities.ts';
import { ProjectRunDefaults } from './project-run-defaults.ts';
import {
  DEFAULT_SIDEBAR_PARTS,
  MAX_SIDEBAR_PARTS,
  ProjectKind,
  SidebarPart,
} from './sidebar-parts.ts';

export const ProjectId = z.uuid();
export type ProjectId = z.infer<typeof ProjectId>;

export const MAX_PROJECT_DESCRIPTION = 500;
export const ProjectDescription = z
  .string()
  .trim()
  .max(MAX_PROJECT_DESCRIPTION)
  .regex(/^[^\r\n]*$/, 'Give a one-line project description');

export const ProjectStatus = z.enum([
  'On track',
  'At risk',
  'Off track',
  'Done',
]);
export type ProjectStatus = z.infer<typeof ProjectStatus>;
export const ProjectGoal = z.string().trim().max(2000);
export const ProjectUpdateNote = z.string().trim().min(1).max(500);

export const ProjectName = z.string().trim().min(1).max(100);

/** Longest project or page icon, in UTF-16 units: room for joined emoji. */
export const MAX_ICON_LENGTH = 16;

/** A short mark shown before the name, usually one emoji. Empty for none. */
export const ProjectIcon = z.string().trim().max(MAX_ICON_LENGTH);

/** Most folders one project can link. */
export const MAX_PROJECT_FOLDERS = 20;

/**
 * An absolute folder path on this machine. The host checks that it is
 * absolute for its own OS; Ariadne only remembers it and never copies it.
 */
export const FolderPath = z
  .string()
  .min(1)
  .max(4096)
  .refine((path) => !path.includes('\0'), 'Path contains a NUL character');

/** A folder linked to a project. */
export const ProjectFolder = z.object({
  path: FolderPath,
  /** The folder was not there when the host last looked. */
  missing: z.boolean(),
  /**
   * Where Ariadne cloned it from (#1199): the address and the branch the
   * server named as its default. Left out for a folder linked by hand.
   */
  cloned: z
    .object({
      url: z.string().max(2_000),
      defaultBranch: z.string().max(300).nullable(),
    })
    .optional(),
});
export type ProjectFolder = z.infer<typeof ProjectFolder>;

/** Slots on the sidebar's tool bar; the views after them wait behind ⋯. */
export const SIDEBAR_BAR_SLOTS = 7;

/** The narrowest, widest and usual width of the sidebar in pixels (#1225). */
export const SIDEBAR_WIDTH = { min: 200, max: 400, usual: 240 } as const;

/** Most views a project's sidebar order can list. */
export const MAX_SIDEBAR_VIEWS = 40;

/** A view of the tool bar by id, such as `tasks` or `runs`. */
export const SidebarViewId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

/**
 * How a project's sidebar is set up (#1217). `views` is the order of the
 * tool bar's views, the first `SIDEBAR_BAR_SLOTS` on the bar and the rest
 * behind ⋯; views it leaves out follow in their usual order, and ids a
 * later version drops are skipped. `tiles` shows words under the icons, as
 * wrapping tiles. `width` is how wide the sidebar is while the project is
 * chosen, between `SIDEBAR_WIDTH.min` and `.max`; left out, it has the usual
 * width, and null in a change takes the project back to it (#1225).
 */
export const SidebarSettings = z.object({
  views: z.array(SidebarViewId).max(MAX_SIDEBAR_VIEWS),
  tiles: z.boolean(),
  /**
   * The parts below the tool bar, in order, each with its hidden flag
   * (#1218). Left out, it has Favourites and Pages (`sidebarParts`).
   */
  parts: z.array(SidebarPart).max(MAX_SIDEBAR_PARTS).optional(),
  width: z
    .int()
    .min(SIDEBAR_WIDTH.min)
    .max(SIDEBAR_WIDTH.max)
    .nullable()
    .optional(),
});
export type SidebarSettings = z.infer<typeof SidebarSettings>;

/** The sidebar of a project that never set it up. */
export const DEFAULT_SIDEBAR: SidebarSettings = {
  views: [],
  tiles: false,
  parts: [...DEFAULT_SIDEBAR_PARTS],
};

/** A project's sidebar parts in order, Favourites and Pages if it has none set. */
export function sidebarParts(project: {
  sidebar?: SidebarSettings | undefined;
}): readonly SidebarPart[] {
  return project.sidebar?.parts ?? DEFAULT_SIDEBAR_PARTS;
}

/** A game or product: a name, an icon and the folders its work lives in. */
export const Project = z.object({
  id: ProjectId,
  name: ProjectName,
  description: ProjectDescription.optional(),
  goal: ProjectGoal.optional(),
  status: ProjectStatus.optional(),
  statusId: z.int().positive().optional(),
  icon: ProjectIcon,
  /**
   * The colour of its tile in the project rail, behind its icon or first
   * letter. Null for one picked from its name.
   */
  color: LabelColor.nullable(),
  /** Pinned projects come first in the rail, in their own section. */
  pinned: z.boolean(),
  /** Position in the rail, from 0. */
  position: z.number().int().nonnegative(),
  /** In the order they were linked. */
  folders: z.array(ProjectFolder),
  /**
   * Its shared folder, where it is meant to be, whether it is there or not.
   * Null or left out for none. Runs, schedules and file search work in it
   * when the project links no folder (see `workFolders`).
   */
  sharedFolder: FolderPath.nullable().optional(),
  /**
   * The provider and model the AI panel and chat start with in this
   * project. Null for the user's own last choice.
   */
  ai: AiChoice.nullable(),
  /**
   * Who Ariadne works as here: its runs and assistant replies sign in with
   * this identity's connections. Null for the default identity.
   */
  identityId: IdentityId.nullable(),
  /**
   * Whether its Claude Code runs may go to the cloud: the user has read what
   * leaves the computer then (the prompt, the GitHub repository and the
   * run's conversation go to Anthropic) and agreed, for this project.
   */
  cloudRuns: z.boolean(),
  /** The same leave for its Codex runs, whose work goes to OpenAI. */
  codexCloudRuns: z.boolean(),
  /**
   * What new runs, schedules and runs started from its tasks begin with
   * (#1083). Null or left out for none: they start from what was last used.
   */
  runDefaults: ProjectRunDefaults.nullable().optional(),
  /** Its sidebar's tool bar; left out reads as `DEFAULT_SIDEBAR`. */
  sidebar: SidebarSettings.optional(),
  /**
   * When it was archived: an archived project leaves the rail, the project
   * lists, Home and search, keeps its pages and tasks and its place in the
   * order, and starts no agent runs. Null while in use.
   */
  archivedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Project = z.infer<typeof Project>;

/**
 * The folders work in `project` happens in: its linked folders, or its
 * shared folder when it links none (#1181). One rule for runs, schedules
 * and file search, in the host and in the screens.
 */
export const workFolders = (project: {
  folders: readonly Pick<ProjectFolder, 'path'>[];
  sharedFolder?: string | null | undefined;
}): string[] =>
  project.folders.length > 0
    ? project.folders.map((folder) => folder.path)
    : project.sharedFolder
      ? [project.sharedFolder]
      : [];

/** Why `project` has nowhere to work, or '' when it has somewhere. */
export const noWorkFolderReason = (
  project: Pick<Project, 'name' | 'folders' | 'sharedFolder'>,
): string =>
  workFolders(project).length > 0
    ? ''
    : `${project.name} has no linked or shared folder. Link a folder or make a shared folder in its settings to run agents in it.`;

/** Whether `project` is archived. */
export const isArchived = (project: Pick<Project, 'archivedAt'>): boolean =>
  project.archivedAt !== null;

/**
 * `projects` (in order) with project `id` moved to `index` among those not
 * archived, archived ones staying in their slots, as `projects.move` does.
 * Undefined when `id` is not a project in use or the move changes nothing.
 */
export function moveAmongActive<T extends Pick<Project, 'id' | 'archivedAt'>>(
  projects: readonly T[],
  id: string,
  index: number,
): T[] | undefined {
  const active = projects.filter((project) => !isArchived(project));
  const from = active.findIndex((project) => project.id === id);
  const [moved] = from < 0 ? [] : active.splice(from, 1);
  const to = Math.min(index, active.length);
  if (!moved || to === from) return undefined;
  active.splice(to, 0, moved);
  let next = 0;
  return projects.map((project) =>
    isArchived(project) ? project : active[next++]!,
  );
}

export const ProjectMethods = {
  /** Every project, archived ones too, in rail order. */
  'projects.list': {
    params: z
      .undefined()
      .or(z.null())
      .transform(() => undefined),
    result: z.array(Project),
  },
  /** Adds a project at the end, with any folders given. */
  'projects.create': {
    params: z.object({
      name: ProjectName,
      icon: ProjectIcon.default(''),
      folders: z.array(FolderPath).max(MAX_PROJECT_FOLDERS).default([]),
      /** What it starts from: sets its first sidebar parts (#1218). */
      kind: ProjectKind.optional(),
      /** Who it works as; left out for the default identity (#1084). */
      identityId: IdentityId.optional(),
      /** Starts its Instructions from this project's (#1084). */
      instructionsFrom: ProjectId.optional(),
    }),
    result: Project,
  },
  /**
   * **Duplicate project** (#1084): a new project with the same icon,
   * colour, AI model, identity, run defaults, sidebar and Instructions, and
   * no memory, files, folders, pages or tasks. `name` defaults to
   * `<name> copy`.
   */
  'projects.duplicate': {
    params: z.object({ id: ProjectId, name: ProjectName.optional() }),
    result: Project,
  },
  /**
   * Renames a project, changes its icon, colour, pin, AI model or identity,
   * or archives or restores it. Fields left out stay as they are; `ai: null`
   * clears the model, `identityId: null` goes back to the default identity
   * and `color: null` to the colour picked from its name.
   */
  'projects.update': {
    params: z.object({
      id: ProjectId,
      name: ProjectName.optional(),
      description: ProjectDescription.optional(),
      goal: ProjectGoal.optional(),
      status: ProjectStatus.optional(),
      note: ProjectUpdateNote.optional(),
      undoStatus: z.int().positive().optional(),
      icon: ProjectIcon.optional(),
      color: LabelColor.nullable().optional(),
      pinned: z.boolean().optional(),
      ai: AiChoice.nullable().optional(),
      identityId: IdentityId.nullable().optional(),
      cloudRuns: z.boolean().optional(),
      codexCloudRuns: z.boolean().optional(),
      /** What new runs begin with; null clears it. */
      runDefaults: ProjectRunDefaults.nullable().optional(),
      /** The tool bar's order and tiles; what is left out stays. */
      sidebar: SidebarSettings.partial().optional(),
      /** True archives it, false restores it to where it was. */
      archived: z.boolean().optional(),
    }),
    result: Project,
  },
  /**
   * Moves a project to `index` in the rail's order, counted among the
   * projects not archived (archived ones keep their places), and returns
   * them all in their new order.
   */
  'projects.move': {
    params: z.object({
      id: ProjectId,
      index: z.number().int().nonnegative(),
    }),
    result: z.array(Project),
  },
  /** Links a folder. Linking one it already has changes nothing. */
  'projects.addFolder': {
    params: z.object({ id: ProjectId, path: FolderPath }),
    result: Project,
  },
  /**
   * Points the link at `path` to the folder `to` instead (a folder that
   * moved), keeping its place in the list and where it was cloned from.
   * Both folders are left alone on disk.
   */
  'projects.moveFolder': {
    params: z.object({ id: ProjectId, path: FolderPath, to: FolderPath }),
    result: Project,
  },
  /** Unlinks a folder. The folder itself is left alone. */
  'projects.removeFolder': {
    params: z.object({ id: ProjectId, path: FolderPath }),
    result: Project,
  },
  /**
   * Deletes a project. Its pages and tasks stay, in no project; its folders
   * are only unlinked.
   */
  'projects.delete': {
    params: z.object({
      id: ProjectId,
      /**
       * Also removes its shared folder, which the caller has emptied into
       * the trash; a folder that still holds something is left (#1084).
       */
      removeSharedFolder: z.boolean().optional(),
    }),
    result: z.object({ deleted: ProjectId }),
  },
} as const;

/** Events the host pushes about projects. */
export const ProjectEvents = [
  /** Projects were created, changed or deleted. */
  z.object({
    type: z.literal('event'),
    event: z.literal('projects.changed'),
    data: z.object({}),
  }),
] as const;
