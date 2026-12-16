import { PageId } from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { type PageActions } from './mcp-page-create.ts';
import { text } from './mcp-answer.ts';
import { ProjectRef, projectName } from './mcp-projects.ts';
import { AGENT_ORIGIN } from './origins.ts';

/**
 * Lets agents archive pages (#1226): out of the tree, still found by search
 * and links. Archiving changes nothing else, so it is as easy to undo as to
 * do, and `unarchive_page` is the undo. `peek_page` reads a page's start and
 * counts without opening it (#1224).
 */
export function registerArchiveTools(
  server: McpServer,
  { pages, comments, guard, refuseUserOnly, projectById, scope }: PageActions,
): void {
  server.registerTool(
    'archive_page',
    {
      title: 'Archive page',
      description:
        'Take a page and every page inside it out of the page tree without deleting them. Search, links and backlinks still find them, marked archived, and unarchive_page puts them back where they were.',
      inputSchema: { id: PageId },
      annotations: { idempotentHint: true },
    },
    guard(({ id }: { id: string }) => {
      refuseUserOnly(id, true);
      const title = pages.list().find((page) => page.id === id)?.title;
      const archived = pages.archive.put(id, AGENT_ORIGIN).length;
      if (archived === 0)
        return text(`“${title || 'Untitled'}” is already archived.`);
      const inside = archived - 1;
      return text(
        `Archived “${title || 'Untitled'}”${inside === 0 ? '' : ` and ${inside === 1 ? 'one page' : `${inside} pages`} inside it`}.`,
      );
    }),
  );

  server.registerTool(
    'unarchive_page',
    {
      title: 'Unarchive page',
      description:
        'Put an archived page back in the tree with the pages archived along with it. It returns to its parent, or to the top level of its project when that parent is still archived.',
      inputSchema: { id: PageId },
      annotations: { idempotentHint: true },
    },
    guard(({ id }: { id: string }) => {
      refuseUserOnly(id);
      const restored = pages.archive.restore(id, AGENT_ORIGIN).length;
      return text(
        restored === 0
          ? 'That page is not archived.'
          : `Unarchived page ${id}. Pages put back: ${restored}.`,
      );
    }),
  );

  server.registerTool(
    'list_archived_pages',
    {
      title: 'List archived pages',
      description:
        'Pages that were archived, newest first, each with the number of pages inside it. Give a project to list only its pages, and offset to continue.',
      inputSchema: {
        offset: z.number().int().nonnegative().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        project: ProjectRef.optional(),
      },
      annotations: { readOnlyHint: true },
    },
    guard(
      ({
        offset = 0,
        limit = 50,
        project,
      }: {
        offset?: number | undefined;
        limit?: number | undefined;
        project?: string | undefined;
      }) => {
        const only = scope(project);
        const entries = pages.archive
          .list()
          .filter((page) => !only || page.projectId === only.id);
        if (!entries.length)
          return text(
            only
              ? `${projectName(only)} has no archived pages.`
              : 'No pages are archived.',
          );
        const lines = entries.slice(offset, offset + limit).map((page) => {
          const home =
            page.projectId === null ? undefined : projectById(page.projectId);
          return `- ${page.title || 'Untitled'} (id: ${page.id}, archived: ${page.archivedAt}, subpages: ${page.subpages}${home ? `, project: ${projectName(home)}` : ''})`;
        });
        if (offset + limit < entries.length)
          lines.push(`More pages available with offset ${offset + limit}.`);
        return text(lines.join('\n') || 'No more archived pages.');
      },
    ),
  );

  server.registerTool(
    'peek_page',
    {
      title: 'Peek at page',
      description:
        'A page in a few lines without reading all of it: the start of its text, word count, who changed it and when, and how many pages are inside it, link to it and have open comments. Use read_page for the whole page.',
      inputSchema: { id: PageId },
      annotations: { readOnlyHint: true },
    },
    guard(({ id }: { id: string }) => {
      if (!comments) return text('Peeking is not available here.');
      const peek = pages.peek(id, comments);
      const title = pages.list().find((page) => page.id === id)?.title;
      return text(
        [
          `“${title || 'Untitled'}” (id: ${id})`,
          peek.excerpt === '' ? '(no text yet)' : peek.excerpt,
          `${peek.words} words · edited ${peek.updatedAt} · made ${peek.createdAt}`,
          `${peek.subpages} subpages · ${peek.backlinks} backlinks · ${peek.openComments} open comments`,
          peek.editors.length ? `Changed by: ${peek.editors.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      );
    }),
  );
}
