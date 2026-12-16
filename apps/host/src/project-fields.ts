import {
  AiChoice,
  ProjectRunDefaults,
  LabelColor,
  SidebarViewId,
  DEFAULT_SIDEBAR_PARTS,
  partsForKind,
  readSidebarParts,
  type ProjectKind,
  type SidebarPart,
  type ProjectStatus,
  type ProjectFolder,
  type SidebarSettings,
} from '@ariadne/contracts';
import type { projectFolders, projects } from './db/schema.ts';

/*
 * The pure rules of a project's stored fields: what an update changes, and
 * how stored columns read back. Apart from `projects.ts`, which holds the
 * store itself.
 */

type ProjectRow = typeof projects.$inferSelect;
type FolderRow = typeof projectFolders.$inferSelect;

const now = () => new Date().toISOString();

/** What `update` can change; fields left out stay as they are. */
export interface ProjectFields {
  goal?: string | undefined;
  status?: ProjectStatus | undefined;
  note?: string | undefined;
  undoStatus?: number | undefined;
  name?: string | undefined;
  icon?: string | undefined;
  description?: string | undefined;
  color?: LabelColor | null | undefined;
  pinned?: boolean | undefined;
  ai?: AiChoice | null | undefined;
  /** An identity's id; null for the default one. */
  identityId?: string | null | undefined;
  /** Whether its Claude Code runs may go to the cloud. */
  cloudRuns?: boolean | undefined;
  /** Whether its Codex runs may go to the cloud. */
  codexCloudRuns?: boolean | undefined;
  /** What new runs begin with; null clears it. */
  runDefaults?: ProjectRunDefaults | null | undefined;
  /** The tool bar's order and tiles; what is left out stays. */
  sidebar?:
    | {
        views?: string[] | undefined;
        tiles?: boolean | undefined;
        parts?: SidebarPart[] | undefined;
        /** Pixels; null takes the usual width. */
        width?: number | null | undefined;
      }
    | undefined;
  /** True archives it, false restores it. */
  archived?: boolean | undefined;
}

/** What a new project is made from. */
export interface NewProject extends Pick<
  ProjectFields,
  'icon' | 'description' | 'color'
> {
  name: string;
  folders?: readonly string[];
  /** What it starts from: sets its first sidebar parts. */
  kind?: ProjectKind | undefined;
}

/** The stored parts a new project of `kind` starts with; null for the usual. */
export const startingParts = (kind: ProjectKind | undefined) =>
  kind ? JSON.stringify(partsForKind(kind)) : null;

/** The columns `fields` change, compared with the stored `before`. */
export function changedFields(
  before: ProjectRow,
  fields: ProjectFields,
): Partial<ProjectRow> {
  const set: Partial<ProjectRow> = {};
  for (const key of ['name', 'icon', 'description', 'goal'] as const) {
    const value = fields[key]?.trim();
    if (value !== undefined && value !== before[key]) set[key] = value;
  }
  if (fields.color !== undefined && fields.color !== before.color)
    set.color = fields.color;
  for (const key of ['pinned', 'cloudRuns', 'codexCloudRuns'] as const) {
    const value = fields[key];
    if (value !== undefined && value !== before[key]) set[key] = value;
  }
  if (
    fields.identityId !== undefined &&
    fields.identityId !== before.identityId
  )
    set.identityId = fields.identityId;
  return {
    ...set,
    ...changedSidebar(before, fields.sidebar),
    ...changedAi(before, fields.ai),
    ...changedRunDefaults(before, fields.runDefaults),
    ...changedArchive(before, fields.archived),
  };
}

/** The tool bar columns `sidebar` changes; what it leaves out stays. */
function changedSidebar(
  before: ProjectRow,
  sidebar: ProjectFields['sidebar'],
): Partial<ProjectRow> {
  if (!sidebar) return {};
  const set: Partial<ProjectRow> = {};
  if (sidebar.views !== undefined) {
    // Each id once, in the order given.
    const views = JSON.stringify([...new Set(sidebar.views)]);
    if (views !== before.sidebarViews) set.sidebarViews = views;
  }
  if (sidebar.tiles !== undefined && sidebar.tiles !== before.sidebarTiles)
    set.sidebarTiles = sidebar.tiles;
  if (sidebar.width !== undefined && sidebar.width !== before.sidebarWidth)
    set.sidebarWidth = sidebar.width;
  if (sidebar.parts !== undefined) {
    // Each id once and each built-in part once, as they are read back.
    const parts = JSON.stringify(readSidebarParts(sidebar.parts));
    if (parts !== (before.sidebarParts ?? undefined)) set.sidebarParts = parts;
  }
  return set;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return [];
  }
}

/** A project's stored sidebar; ids a later version wrote badly are skipped. */
export function sidebarOf(row: ProjectRow): SidebarSettings {
  let stored: unknown;
  try {
    stored = JSON.parse(row.sidebarViews);
  } catch {
    stored = [];
  }
  const views = Array.isArray(stored)
    ? stored.filter(
        (id): id is string =>
          typeof id === 'string' && SidebarViewId.safeParse(id).success,
      )
    : [];
  const parts =
    row.sidebarParts === null
      ? [...DEFAULT_SIDEBAR_PARTS]
      : readSidebarParts(parseJson(row.sidebarParts));
  return {
    views,
    tiles: row.sidebarTiles,
    parts,
    ...(row.sidebarWidth === null ? {} : { width: row.sidebarWidth }),
  };
}

/** The archive column `archived` changes: archived now, or back in use. */
function changedArchive(
  before: ProjectRow,
  archived: boolean | undefined,
): Partial<ProjectRow> {
  if (archived === undefined || archived === (before.archivedAt !== null))
    return {};
  return { archivedAt: archived ? now() : null };
}

/** The AI model columns `ai` changes; `null` clears them. */
function changedAi(
  before: ProjectRow,
  ai: AiChoice | null | undefined,
): Partial<ProjectRow> {
  if (ai === undefined) return {};
  const { provider = null, model = null } = ai ?? {};
  if (provider === before.aiProvider && model === before.aiModel) return {};
  return { aiProvider: provider, aiModel: model };
}

/** A stored tile colour, or null for one the app picks from the name. */
export function colorOf(stored: string | null): LabelColor | null {
  const parsed = LabelColor.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

/**
 * A project's stored AI model, or null for none. A provider a later version
 * no longer knows counts as none rather than breaking the project list.
 */
export function aiChoiceOf(row: ProjectRow): AiChoice | null {
  const parsed = AiChoice.safeParse({
    provider: row.aiProvider,
    model: row.aiModel,
  });
  return parsed.success ? parsed.data : null;
}

/** Where Ariadne cloned a linked folder from, if it did (#1199). */
export function clonedOf(row: FolderRow): Pick<ProjectFolder, 'cloned'> {
  return row.clonedFrom === null
    ? {}
    : { cloned: { url: row.clonedFrom, defaultBranch: row.defaultBranch } };
}

/** The run defaults column `runDefaults` changes; `null` clears it. */
function changedRunDefaults(
  before: ProjectRow,
  runDefaults: ProjectFields['runDefaults'],
): Partial<ProjectRow> {
  if (runDefaults === undefined) return {};
  const stored =
    runDefaults === null
      ? null
      : JSON.stringify(ProjectRunDefaults.parse(runDefaults));
  return stored === before.runDefaults ? {} : { runDefaults: stored };
}

/**
 * A project's stored run defaults, or null for none. Defaults a later
 * version wrote that this one can't read count as none rather than
 * breaking the project list.
 */
export function runDefaultsOf(row: ProjectRow): ProjectRunDefaults | null {
  if (row.runDefaults === null) return null;
  try {
    const parsed = ProjectRunDefaults.safeParse(JSON.parse(row.runDefaults));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
