import {
  BUILT_IN,
  MAX_SIDEBAR_PARTS,
  PROJECT_KIND_INFO,
  partTitle,
  partsForKind,
  ProjectKind,
  SIDEBAR_PART_TYPES,
  WebUrl,
  type Page,
  type Project,
  type SavedView,
  type SidebarPart,
  type SidebarPartType,
  DEFAULT_SIDEBAR_PARTS,
  sidebarParts,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Ask } from './confirmations/confirmations.ts';
import { failure, text, type ToolResult } from './mcp-answer.ts';
import { ProjectError, type ProjectStore } from './projects.ts';

/*
 * The tools that read and change a project's sidebar parts (#1218). The
 * parts are the user's own layout, so every change waits for their click in
 * the app, as removing browsing history does; the user can start the sidebar again from a kind in Settings.
 */

/** What the tools need beside the project store. */
export interface SidebarToolsEnv {
  projects: ProjectStore;
  pages: { list(): Page[] };
  /** The saved task views, to check one a part points at. */
  savedViews: { list(): SavedView[] };
  /** Asks the user in the app; without it nothing changes. */
  ask?: Ask | undefined;
  /** Who is asking, in words, for the question. */
  asker: string;
  /** Who the change is credited to. */
  origin: unknown;
  /** The project an agent named, or a ProjectError an agent can read. */
  find(ref: string): Project;
}

const ACTIONS = [
  'add',
  'remove',
  'hide',
  'show',
  'move',
  'use_kind',
  'reset',
] as const;
type Action = (typeof ACTIONS)[number];

/** One change to a list of parts, as the tool is called with it. */
export interface SidebarChange {
  action: Action;
  /** The part's id, or the name of a built-in part such as `agents`. */
  part?: string | undefined;
  /** For `add`: the kind of part. */
  type?: SidebarPartType | undefined;
  page?: string | undefined;
  savedView?: string | undefined;
  url?: string | undefined;
  title?: string | undefined;
  /** For `move` and `add`: the place among the parts, from 0. */
  index?: number | undefined;
  kind?: ProjectKind | undefined;
}

/** What a change did: the new list and a sentence for the user's question. */
export type SidebarResult =
  { parts: SidebarPart[]; summary: string } | { error: string };

/** Everything a change needs to know about the workspace. */
export interface SidebarFacts {
  /** The pages of the project, by id. */
  pages: ReadonlyMap<string, Page>;
  savedViews: ReadonlyMap<string, SavedView>;
}

/** A part by its id, or by the name of a built-in kind. */
function findPart(
  parts: readonly SidebarPart[],
  ref: string | undefined,
): SidebarPart | undefined {
  if (ref === undefined) return undefined;
  const wanted = ref.trim().toLowerCase();
  return (
    parts.find((part) => part.id === wanted) ??
    parts.find((part) => BUILT_IN.has(part.type) && part.type === wanted)
  );
}

function freshId(base: string, parts: readonly SidebarPart[]): string {
  const taken = new Set(parts.map((part) => part.id));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** A page or database of the project, pinned as a part. */
function pagePart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
  facts: SidebarFacts,
): SidebarPart | string {
  const page =
    change.page === undefined ? undefined : facts.pages.get(change.page);
  if (!page)
    return 'Give the id of a page of this project as page (list_pages shows them).';
  if (parts.some((p) => 'pageId' in p && p.pageId === page.id))
    return 'The sidebar already has that page as a part.';
  return {
    id: freshId(`page-${page.id.slice(0, 8)}`, parts),
    type: page.isDatabase ? 'database' : 'page',
    hidden: false,
    pageId: page.id,
  };
}

/** A saved task view of the project, pinned as a part. */
function viewPart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
  facts: SidebarFacts,
): SidebarPart | string {
  const view =
    change.savedView === undefined
      ? undefined
      : facts.savedViews.get(change.savedView);
  if (!view)
    return 'Give the id of a saved task view of this project as saved_view.';
  if (parts.some((p) => 'savedViewId' in p && p.savedViewId === view.id))
    return 'The sidebar already has that task view as a part.';
  return {
    id: freshId(`view-${view.id.slice(0, 8)}`, parts),
    type: 'tasks',
    hidden: false,
    savedViewId: view.id,
  };
}

/** A link to a web address. */
function linkPart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
): SidebarPart | string {
  const url = WebUrl.safeParse(change.url);
  const title = change.title?.trim();
  if (!url.success || !title)
    return 'A link part needs a web address as url and a short title.';
  return {
    id: freshId('link', parts),
    type: 'link',
    hidden: false,
    url: url.data,
    title: title.slice(0, 100),
  };
}

/** The part an `add` makes, or what is wrong with the call. */
function newPart(
  change: SidebarChange,
  parts: readonly SidebarPart[],
  facts: SidebarFacts,
): SidebarPart | string {
  const { type } = change;
  if (type === undefined)
    return `Say which part to add: ${SIDEBAR_PART_TYPES.join(', ')}.`;
  if (BUILT_IN.has(type)) {
    if (parts.some((part) => part.type === type))
      return `The sidebar already has a ${type} part. Use show to bring it back if it is hidden.`;
    return { id: type, type, hidden: false } as SidebarPart;
  }
  if (type === 'page' || type === 'database')
    return pagePart(change, parts, facts);
  if (type === 'tasks') return viewPart(change, parts, facts);
  return linkPart(change, parts);
}

const name = (part: SidebarPart) => `${partTitle(part)}`;

/** The actions that replace every part: a kind to start from, or the usual two. */
function wholeList(change: SidebarChange): SidebarResult {
  if (change.action === 'reset')
    return {
      parts: [...DEFAULT_SIDEBAR_PARTS],
      summary: 'Put the sidebar back to Favourites and Pages.',
    };
  if (!change.kind) return { error: 'Say which kind to start from.' };
  const { name: kind, parts } = PROJECT_KIND_INFO[change.kind];
  return {
    parts: partsForKind(change.kind),
    summary: `Start the sidebar again from ${kind} (${parts.join(', ')}).`,
  };
}

function addPart(
  parts: readonly SidebarPart[],
  change: SidebarChange,
  facts: SidebarFacts,
): SidebarResult {
  if (parts.length >= MAX_SIDEBAR_PARTS)
    return { error: `A sidebar holds at most ${MAX_SIDEBAR_PARTS} parts.` };
  const made = newPart(change, parts, facts);
  if (typeof made === 'string') return { error: made };
  const at = Math.min(Math.max(change.index ?? parts.length, 0), parts.length);
  const list = [...parts];
  list.splice(at, 0, made);
  const place = at === parts.length ? '' : ` at place ${at + 1}`;
  return {
    parts: list,
    summary: `Add ${name(made)} to the sidebar${place}.`,
  };
}

/** Applies `change` to `parts`; nothing is saved here. */
export function changeParts(
  parts: readonly SidebarPart[],
  change: SidebarChange,
  facts: SidebarFacts,
): SidebarResult {
  const { action } = change;
  if (action === 'use_kind' || action === 'reset') return wholeList(change);
  if (action === 'add') return addPart(parts, change, facts);
  const found = findPart(parts, change.part);
  if (!found)
    return {
      error: `No part “${change.part ?? ''}” in this sidebar. read_project_sidebar lists its parts.`,
    };
  return changeOne(parts, found, change);
}

/** An action on the one part it names: remove, hide, show or move. */
function changeOne(
  parts: readonly SidebarPart[],
  found: SidebarPart,
  change: SidebarChange,
): SidebarResult {
  const { action } = change;
  if (action === 'remove')
    return {
      parts: parts.filter((part) => part.id !== found.id),
      summary: `Remove ${name(found)} from the sidebar.`,
    };
  if (action === 'hide' || action === 'show') {
    const hidden = action === 'hide';
    if (found.hidden === hidden)
      return {
        error: `${name(found)} is already ${hidden ? 'hidden' : 'shown'}.`,
      };
    return {
      parts: parts.map((part) =>
        part.id === found.id ? { ...part, hidden } : part,
      ),
      summary: `${hidden ? 'Hide' : 'Show'} ${name(found)} in the sidebar.`,
    };
  }
  // move
  if (change.index === undefined)
    return { error: 'Give the place to move it to as index.' };
  const rest = parts.filter((part) => part.id !== found.id);
  const at = Math.min(Math.max(change.index, 0), rest.length);
  rest.splice(at, 0, found);
  return {
    parts: rest,
    summary: `Move ${name(found)} to place ${at + 1} in the sidebar.`,
  };
}

/** The parts as an agent reads them, one line each. */
function describeParts(project: Project): string {
  const parts = sidebarParts(project);
  if (parts.length === 0) return 'The sidebar has no parts.';
  return parts
    .map((part, index) => {
      const target =
        'pageId' in part
          ? ` page ${part.pageId}`
          : 'savedViewId' in part
            ? ` saved view ${part.savedViewId}`
            : 'url' in part
              ? ` ${part.url}`
              : '';
      const title = part.type === 'link' ? ` “${part.title}”` : '';
      return `${index}. ${part.id} (${part.type}${title}${target})${part.hidden ? ', hidden' : ''}`;
    })
    .join('\n');
}

/** Registers the two tools for reading and changing a project's sidebar. */
export function registerSidebarTools(
  server: McpServer,
  env: SidebarToolsEnv,
): void {
  const ProjectRef = z
    .string()
    .min(1)
    .max(4096)
    .describe(
      'Only this project: its name, its id, or a full path inside one of its linked folders',
    );
  const withProject = async (
    ref: string,
    run: (project: Project) => ToolResult | Promise<ToolResult>,
  ): Promise<ToolResult> => {
    try {
      return await run(env.find(ref));
    } catch (error) {
      if (error instanceof ProjectError) return failure(error.message);
      throw error;
    }
  };
  server.registerTool(
    'read_project_sidebar',
    {
      title: 'Read project sidebar',
      description:
        'List the parts of a project’s sidebar in order, with each part’s id, kind and whether it is hidden. Parts are Agents, Code, Favourites, Pages, a database or page of the project, a saved task view and a link. Change them with change_project_sidebar.',
      inputSchema: { project: ProjectRef },
      annotations: { readOnlyHint: true },
    },
    ({ project }) =>
      withProject(project, (found) =>
        text(`Sidebar parts of ${found.name}:\n${describeParts(found)}`),
      ),
  );

  server.registerTool(
    'change_project_sidebar',
    {
      title: 'Change project sidebar',
      description: `Add, remove, hide, show or move one part of a project’s sidebar, start it again from a kind of project, or put it back to Favourites and Pages. Ariadne asks the user in the app and changes nothing until they click Change; if they say no or do not answer, nothing changes. Actions: ${ACTIONS.join(', ')}. For add, give type (${SIDEBAR_PART_TYPES.join(', ')}) and, for page or database, the page id as page; for tasks, a saved view id as saved_view; for link, url and title. For remove, hide, show and move, give part: its id from read_project_sidebar, or a built-in name such as agents. Kinds: ${ProjectKind.options.join(', ')}.`,
      inputSchema: z.strictObject({
        project: ProjectRef,
        action: z.enum(ACTIONS),
        part: z.string().max(100).optional(),
        type: z.enum(SIDEBAR_PART_TYPES).optional(),
        page: z.uuid().optional(),
        saved_view: z.uuid().optional(),
        url: z.string().max(2048).optional(),
        title: z.string().max(100).optional(),
        index: z.number().int().nonnegative().optional(),
        kind: ProjectKind.optional(),
      }),
    },
    ({ project, saved_view: savedView, ...change }, extra) =>
      withProject(project, async (found) => {
        const parts = [...sidebarParts(found)];
        const facts: SidebarFacts = {
          pages: new Map(
            env.pages
              .list()
              .filter((page) => page.projectId === found.id)
              .map((page) => [page.id, page]),
          ),
          savedViews: new Map(
            env.savedViews
              .list()
              .filter((view) => view.projectId === found.id)
              .map((view) => [view.id, view]),
          ),
        };
        const result = changeParts(parts, { ...change, savedView }, facts);
        if ('error' in result) return failure(result.error);
        const answer = await env.ask?.(
          {
            title: `Change the sidebar of ${found.name}?`,
            detail: `${result.summary}`,
            action: 'Change',
            asker: env.asker,
          },
          extra.signal,
        );
        if (answer !== 'allowed')
          return failure(
            answer === 'declined'
              ? 'The user said no in Ariadne. Nothing changed. Do not ask again unless the user asks.'
              : 'The user did not answer in Ariadne in time, or the app is not open. Nothing changed. Tell the user what you wanted to change and ask them to try again.',
          );
        // The sidebar may have changed while the user was asked.
        const now = [...sidebarParts(env.projects.get(found.id))];
        const again = changeParts(now, { ...change, savedView }, facts);
        if ('error' in again)
          return failure(
            `The sidebar changed while the user was asked. ${again.error}`,
          );
        const saved = env.projects.update(
          found.id,
          { sidebar: { parts: again.parts } },
          env.origin,
        );
        return text(`${again.summary}\n${describeParts(saved)}`);
      }),
  );
}
