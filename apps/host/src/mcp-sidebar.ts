import {
  changeParts,
  ProjectKind,
  MAX_SEARCH_PART_WORDS,
  SearchPartKind,
  SearchSince,
  SIDEBAR_ACTIONS,
  SIDEBAR_PART_TYPES,
  sidebarParts,
  type Page,
  type Project,
  type SavedView,
  type SidebarFacts,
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
      const title =
        part.type === 'link' || part.type === 'search'
          ? ` “${part.title}”`
          : '';
      const looks =
        part.type === 'search'
          ? ` ${part.kind}s${part.words ? ` about “${part.words}”` : ''}, ${part.since === 'any' ? 'any time' : `since the start of ${part.since === 'week' ? 'this week' : part.since === 'today' ? 'today' : 'this month'}`}`
          : '';
      return `${index}. ${part.id} (${part.type}${title}${target}${looks})${part.hidden ? ', hidden' : ''}`;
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
        'List the parts of a project’s sidebar in order, with each part’s id, kind and whether it is hidden. Parts are Agents, Code, Favourites, Pages, a database or page of the project, a saved task view, a link and a search (a smart section listing the pages or tasks that match). Change them with change_project_sidebar.',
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
      description: `Add, remove, hide, show or move one part of a project’s sidebar, start it again from a kind of project, change a search part, or put it back to Favourites and Pages. Ariadne asks the user in the app and changes nothing until they click Change; if they say no or do not answer, nothing changes. Actions: ${SIDEBAR_ACTIONS.join(', ')}. For add, give type (${SIDEBAR_PART_TYPES.join(', ')}) and, for page or database, the page id as page; for tasks, a saved view id as saved_view; for link, url and title; for search, search_kind (page or task), words, since (any, today, week or month) and a title. For edit, give part (a search part’s id) and what to change. For remove, hide, show and move, give part: its id from read_project_sidebar, or a built-in name such as agents. Kinds: ${ProjectKind.options.join(', ')}.`,
      inputSchema: z.strictObject({
        project: ProjectRef,
        action: z.enum(SIDEBAR_ACTIONS),
        part: z.string().max(100).optional(),
        type: z.enum(SIDEBAR_PART_TYPES).optional(),
        page: z.uuid().optional(),
        saved_view: z.uuid().optional(),
        url: z.string().max(2048).optional(),
        title: z.string().max(100).optional(),
        index: z.number().int().nonnegative().optional(),
        kind: ProjectKind.optional(),
        search_kind: SearchPartKind.optional(),
        words: z.string().max(MAX_SEARCH_PART_WORDS).optional(),
        since: SearchSince.optional(),
      }),
    },
    (
      { project, saved_view: savedView, search_kind: searchKind, ...rest },
      extra,
    ) =>
      withProject(project, async (found) => {
        const change = { ...rest, searchKind };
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
