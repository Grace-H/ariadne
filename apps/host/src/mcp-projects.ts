import {
  FolderPath,
  isArchived,
  LabelColor,
  ProjectName,
  ProjectIcon,
  ProjectDescription,
  ProjectGoal,
  ProjectStatus,
  ProjectUpdateNote,
  SidebarViewId,
  MAX_SIDEBAR_VIEWS,
  SIDEBAR_WIDTH,
  ProjectKind,
  type Project,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { AGENT_ORIGIN } from './origins.ts';
import type { PageStore } from './pages.ts';
import type { SharedFolders } from './project-context/shared-folder.ts';
import {
  isInside,
  normalizeFolder,
  ProjectError,
  type ProjectStore,
} from './projects.ts';
import type { TaskStore } from './tasks/store.ts';
import { failure, text, type ToolResult } from './mcp-answer.ts';
import { registerSidebarTools } from './mcp-sidebar.ts';
import type { Ask } from './confirmations/confirmations.ts';

/** How an agent names a project in the page and task tools. */
export const ProjectRef = z
  .string()
  .min(1)
  .max(4096)
  .describe(
    'Only this project: its name, its id, or a full path inside one of its linked folders, such as your working folder',
  );

/** A project as `🎮 Name`, or just the name without an icon. */
export const projectName = (project: Project) =>
  `${project.icon ? `${project.icon} ` : ''}${project.name}`;

/**
 * Finds a project by full folder path (the deepest linked folder holding
 * it), id, or name (any case). Throws a ProjectError an agent can read.
 */
export function findProject(
  projects: ProjectStore | undefined,
  ref: string,
): Project {
  if (!projects) throw new ProjectError('Projects are not available here.');
  const wanted = ref.trim();
  if (isAbsolute(wanted)) {
    const found = projects.forFolder(wanted);
    if (found.length === 0) {
      throw new ProjectError(
        `No project links a folder that holds ${wanted}. Link the folder to a project in Ariadne first.`,
      );
    }
    if (found.length > 1) {
      throw new ProjectError(
        `${wanted} is in a folder linked to ${found.length} projects (${found
          .map((project) => `${project.name}, id: ${project.id}`)
          .join('; ')}); pass the id of the one you mean.`,
      );
    }
    return found[0]!;
  }
  // A path the host cannot place, such as ~/games, is not a name either.
  if (/[\\/]/.test(wanted) || wanted.startsWith('~')) {
    throw new ProjectError(
      `“${wanted}” is not a full path. Give a full path, such as your working folder, or a project name or id.`,
    );
  }
  const all = projects.list();
  const byId = all.find((project) => project.id === wanted);
  if (byId) return byId;
  const name = wanted.toLowerCase();
  const named = all.filter((project) => project.name.toLowerCase() === name);
  if (named.length === 1) return named[0]!;
  if (named.length > 1) {
    throw new ProjectError(
      `${named.length} projects are called “${wanted}”; use the id from list_projects.`,
    );
  }
  throw new ProjectError(
    `No project called “${wanted}”. list_projects shows them all.`,
  );
}

/** Where each project's shared folder is (`SharedFolders.pathOf`). */
export type SharedFolderPaths = Pick<SharedFolders, 'pathOf'>;

/** What the project tools work with. */
export interface ProjectToolsEnv {
  projects: ProjectStore;
  origin: unknown;
  pages: Pick<PageStore, 'list'>;
  tasks: Pick<TaskStore, 'list' | 'views'>;
  sharedFolders?: SharedFolderPaths | undefined;
  /** Asks the user in the app before a change to their sidebar. */
  ask?: Ask | undefined;
  /** Who is asking, in words, for that question. */
  asker?: string;
}

/** The project tools available to agents and the assistant. */
export function registerProjectTools(
  server: McpServer,
  env: ProjectToolsEnv,
): void {
  const { projects, pages, tasks, sharedFolders, origin } = env;
  /** Pages and open tasks per project id, counted in one pass each. */
  const counts = () => {
    const pageCounts = new Map<string, number>();
    for (const page of pages.list()) {
      if (page.projectId)
        pageCounts.set(
          page.projectId,
          (pageCounts.get(page.projectId) ?? 0) + 1,
        );
    }
    const openCounts = new Map<string, number>();
    for (const task of tasks.list()) {
      if (task.projectId && task.status !== 'done')
        openCounts.set(
          task.projectId,
          (openCounts.get(task.projectId) ?? 0) + 1,
        );
    }
    return { pageCounts, openCounts };
  };

  const describe = (
    project: Project,
    { pageCounts, openCounts } = counts(),
  ) => {
    const pageCount = pageCounts.get(project.id) ?? 0;
    const open = openCounts.get(project.id) ?? 0;
    const counts = `${pageCount} ${pageCount === 1 ? 'page' : 'pages'}, ${open} open ${open === 1 ? 'task' : 'tasks'}`;
    const folders =
      project.folders.length === 0
        ? 'no linked folders'
        : `folders: ${project.folders
            .map(
              (folder) => `${folder.path}${folder.missing ? ' (missing)' : ''}`,
            )
            .join(', ')}`;
    const archived = isArchived(project) ? ' (archived)' : '';
    const shared = sharedFolders?.pathOf(project.id);
    const sharedLine = shared
      ? `\n  shared folder (the user and every agent in the project read and write it): ${shared}`
      : '';
    const details = projectDetails(project);
    return `- ${projectName(project)}${archived} (id: ${project.id})\n  ${counts}; ${folders}${sharedLine}${details}`;
  };

  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description:
        'List the projects in order with their ids, descriptions, goals, statuses, tile colours, linked folders, shared folder and how many pages and open tasks each has. Archived projects say so: they are finished, left out of searches without a project, and agents cannot run in them. Pass a project to the page and task tools to see and create only its items.',
      annotations: { readOnlyHint: true },
    },
    () => {
      const all = projects.list();
      if (all.length === 0) return text('There are no projects yet.');
      const known = counts();
      return text(all.map((project) => describe(project, known)).join('\n'));
    },
  );

  server.registerTool(
    'find_project',
    {
      title: 'Find project for a folder',
      description:
        'Find the project a folder belongs to, such as your working folder: the project with a linked folder or shared folder that holds it. Then pass that project to the page and task tools.',
      inputSchema: {
        folder: FolderPath.describe('A full path, such as your working folder'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ folder }) => {
      if (!isAbsolute(folder.trim())) {
        return failure('Give a full path, such as your working folder.');
      }
      const found = projects.forFolder(folder);
      // A project's shared folder is its folder too: runs work there when it links none.
      const path = normalizeFolder(folder);
      for (const project of projects.list()) {
        const shared = sharedFolders?.pathOf(project.id);
        if (
          shared &&
          isInside(path, shared) &&
          !found.some((each) => each.id === project.id)
        )
          found.push(project);
      }
      if (found.length === 0) {
        return text(
          `No project links a folder that holds ${folder.trim()}. Link the folder to a project in Ariadne first.`,
        );
      }
      const known = counts();
      const lines = found.map((project) => describe(project, known)).join('\n');
      return text(
        found.length === 1
          ? lines
          : `That folder is linked to ${found.length} projects; pass the id of the one you mean:\n${lines}`,
      );
    },
  );
  registerProjectWrites(server, projects, origin);
  registerArchiveTool(server, projects);
  registerSidebarTools(server, {
    ...env,
    asker: env.asker ?? 'An agent',
    savedViews: tasks.views,
    find: (ref) => findProject(projects, ref),
  });
}

/** Lets agents archive a finished project and restore it. */
function registerArchiveTool(server: McpServer, projects: ProjectStore): void {
  server.registerTool(
    'archive_project',
    {
      title: 'Archive or restore project',
      description:
        'Archive a finished project, or restore an archived one. Archiving takes it out of the rail, the project lists, Home and searches without a project; its pages, tasks and folders stay, and the user can restore it from Projects. Agents cannot run in an archived project.',
      inputSchema: {
        project: ProjectRef,
        archived: z
          .boolean()
          .default(true)
          .describe('True archives it, false restores it'),
      },
      annotations: { idempotentHint: true },
    },
    ({ project: ref, archived }) =>
      withProject(projects, ref, (project) => {
        if (isArchived(project) === archived)
          return text(
            `${projectName(project)} is already ${archived ? 'archived' : 'in use'}.`,
          );
        projects.update(project.id, { archived }, AGENT_ORIGIN);
        return text(
          archived
            ? `Archived ${projectName(project)}. Its pages and tasks stay; restore it from Projects in the app.`
            : `Restored ${projectName(project)} to where it was.`,
        );
      }),
  );
}

/** What new runs start with, as a line of `list_projects`; empty for none. */
function runDefaultsLine({ runDefaults }: Project): string {
  if (!runDefaults) return '';
  const model = runDefaults.model ? ` (${runDefaults.model})` : '';
  const queue = runDefaults.queue ? ', added to the queue' : '';
  return `\n  new runs start with: ${runDefaults.harness}${model}, permissions ${runDefaults.permissionMode}${queue}`;
}

function projectDetails(project: Project): string {
  const tile = project.color ? `\n  colour: ${project.color}` : '';
  const description = project.description
    ? `\n  description: ${project.description}`
    : '';
  const goal = project.goal ? '\n  goal: ' + project.goal : '';
  const status = project.status ? '\n  status: ' + project.status : '';
  const bar = project.sidebar?.views.length
    ? `\n  tool bar: ${project.sidebar.views.join(', ')}`
    : '';
  const tiles = project.sidebar?.tiles ? '\n  tool bar shows words' : '';
  const width = project.sidebar?.width
    ? `\n  sidebar width: ${project.sidebar.width}px`
    : '';
  const parts = project.sidebar?.parts
    ? `\n  sidebar parts: ${project.sidebar.parts.map((part) => `${part.id}${part.hidden ? ' (hidden)' : ''}`).join(', ')}`
    : '';
  const runs = runDefaultsLine(project);
  return `${goal}${status}${tile}${description}${bar}${tiles}${width}${parts}${runs}${project.pinned ? '\n  pinned' : ''}`;
}

/** The sidebar settings `update_project` takes: the tool bar, its tiles and the width. */
const sidebarFields = {
  sidebar_views: z
    .array(SidebarViewId)
    .max(MAX_SIDEBAR_VIEWS)
    .optional()
    .describe('The tool bar views in order; an empty list resets it'),
  sidebar_tiles: z
    .boolean()
    .optional()
    .describe('True shows words under the tool bar icons'),
  sidebar_width: z
    .int()
    .min(SIDEBAR_WIDTH.min)
    .max(SIDEBAR_WIDTH.max)
    .nullable()
    .optional()
    .describe('The sidebar’s width in pixels; null takes the usual one'),
};

/**
 * Keep folder access, identities, cloud permissions and what new runs may do
 * without asking (their defaults) in the app: agents read them, the user sets them.
 */
function registerProjectWrites(
  server: McpServer,
  projects: ProjectStore,
  origin: unknown,
): void {
  const fields = {
    icon: ProjectIcon.optional().describe(
      'A short icon such as an emoji, or an empty string to remove it',
    ),
    color: LabelColor.nullable()
      .optional()
      .describe('Tile colour, or null to choose from the name'),
    description: ProjectDescription.optional().describe(
      'One line about the project, or an empty string to clear it',
    ),
  };

  server.registerTool(
    'create_project',
    {
      title: 'Create project',
      description:
        'Create a project without linked folders. Pass the returned id as project to create_page and create_task to put work in it. Only the user can link a folder in Ariadne. A kind (software, game, board-game, writing, research, empty) picks its first sidebar parts; without one it has Favourites and Pages.',
      inputSchema: z.strictObject({
        name: ProjectName,
        kind: ProjectKind.optional(),
        ...fields,
      }),
    },
    ({ name, icon, color, description, kind }) => {
      const project = projects.add(
        { name, icon, color, description, kind },
        AGENT_ORIGIN,
      );
      return text(
        `Created ${projectName(project)} (id: ${project.id}) with no linked folders.${projectDetails(project)}`,
      );
    },
  );

  server.registerTool(
    'update_project',
    {
      title: 'Edit project',
      description:
        'Rename or change description, goal (Markdown), icon, tile colour or status. Add a note to post a dated update with the supplied or current status. Read updates with read_project_activity. Omitted fields stay as they are. The sidebar tool bar of views (project-home, tasks, today, upcoming, runs, chat, shared-files, memory, instructions) is set with sidebar_views, in order: the first seven sit on the bar, the rest behind ⋯; sidebar_tiles shows words under the icons; sidebar_width sets the sidebar’s width in pixels (200 to 400) while this project is chosen, and null takes the usual width.',
      inputSchema: z.strictObject({
        project: ProjectRef,
        name: ProjectName.optional(),
        goal: ProjectGoal.optional(),
        status: ProjectStatus.optional(),
        note: ProjectUpdateNote.optional(),
        ...sidebarFields,
        ...fields,
      }),
    },
    ({
      project,
      sidebar_views: views,
      sidebar_tiles: tiles,
      sidebar_width: width,
      ...rest
    }) =>
      withProject(projects, project, ({ id }) => {
        const changes = {
          ...rest,
          ...(views !== undefined || tiles !== undefined || width !== undefined
            ? { sidebar: { views, tiles, width } }
            : {}),
        };
        if (Object.values(changes).every((value) => value === undefined))
          return failure(
            'Give a name, description, icon or colour to change, or a goal, status, note or sidebar setting.',
          );
        // One origin for the whole call, so every change has one author.
        const saved = projects.update(id, changes, origin);
        const posted = changes.note
          ? `\nPosted update (status ${saved.status ?? 'none'}, ${new Date().toISOString()}): ${changes.note}`
          : '';
        return text(
          `Project is now ${projectName(saved)} (id: ${id}).${projectDetails(saved)}${posted}`,
        );
      }),
  );

  server.registerTool(
    'move_project',
    {
      title: 'Move project',
      description:
        'Move a project in list_projects order, counting only unarchived projects. Pinned projects still show first in the rail.',
      inputSchema: z.strictObject({
        project: ProjectRef,
        index: z
          .number()
          .int()
          .nonnegative()
          .describe('From 0 for first, past the end for last'),
      }),
      annotations: { idempotentHint: true },
    },
    ({ project, index }) =>
      withProject(projects, project, (found) => {
        const active = projects
          .move(found.id, index, AGENT_ORIGIN)
          .filter((p) => !isArchived(p));
        const place = active.findIndex((p) => p.id === found.id);
        return text(
          `${projectName(found)} (id: ${found.id}) is now at index ${place} among active projects.`,
        );
      }),
  );
}

function withProject(
  projects: ProjectStore,
  ref: string,
  run: (project: Project) => ToolResult,
): ToolResult {
  try {
    return run(findProject(projects, ref));
  } catch (error) {
    if (error instanceof ProjectError) return failure(error.message);
    throw error;
  }
}
