import {
  ANCHOR_LABEL_SEPARATOR,
  AnchorKind,
  PageId,
  pageHref,
  type AnchorChoice,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { AGENT_ORIGIN } from '../origins.ts';
import { PageError } from '../page-rows.ts';
import type { Anchors } from './service.ts';

const text = (value: string) => ({
  content: [{ type: 'text' as const, text: value }],
});
const failure = (message: string) => ({ ...text(message), isError: true });

/** Most sections `page_sections` lists. */
const MAX_LISTED = 100;

/** Turns a refusal the user would see into an answer for the agent. */
const guard =
  <A>(run: (args: A) => ReturnType<typeof text>) =>
  (args: A) => {
    try {
      return run(args);
    } catch (error) {
      if (error instanceof PageError) return failure(error.message);
      throw error;
    }
  };

function line(choice: AnchorChoice): string {
  const mark = choice.kind === 'heading' ? '#'.repeat(choice.level ?? 1) : '¶';
  return `- ${mark} ${choice.text}${choice.anchor ? ` (^${choice.anchor})` : ''}`;
}

/**
 * Tools to link to a heading or block of a page: list what a page has, and
 * get the link to one, as `[Page › Heading](ariadne:page/<id>#<anchor>)`.
 */
export function registerAnchorTools(
  server: McpServer,
  anchors: Anchors,
  titleOf: (id: string) => string | undefined,
): void {
  server.registerTool(
    'page_sections',
    {
      title: 'Page sections',
      description:
        'List the headings of a page, or with kind "block" its other paragraphs, optionally only those holding a text. A section that already has an id shows it as ^id (read_page shows the same ^id after its line). Use link_to_section to link to one.',
      inputSchema: {
        id: PageId,
        kind: AnchorKind.default('heading'),
        query: z.string().max(200).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    guard(
      ({
        id,
        kind,
        query,
      }: {
        id: string;
        kind: 'heading' | 'block';
        query?: string | undefined;
      }) => {
        const found = anchors.list(id, kind, query ?? '', MAX_LISTED + 1);
        if (found.length === 0) return text('None.');
        const more =
          found.length > MAX_LISTED ? `\n(More; narrow it with a query.)` : '';
        return text(found.slice(0, MAX_LISTED).map(line).join('\n') + more);
      },
    ),
  );

  server.registerTool(
    'link_to_section',
    {
      title: 'Link to a section',
      description:
        'Get the Markdown link to a heading of a page (or with kind "block", one of its paragraphs), found by its words: the heading whose text equals or, failing that, holds the given text. The link follows the section when it is renamed or moved; put it in a page with append_to_page or replace_in_page. Gives the section an id on the page if it had none.',
      inputSchema: {
        id: PageId,
        text: z.string().min(1).max(200),
        kind: AnchorKind.default('heading'),
      },
    },
    guard(
      ({
        id,
        text: wanted,
        kind,
      }: {
        id: string;
        text: string;
        kind: 'heading' | 'block';
      }) => {
        const found = anchors.list(id, kind, wanted, MAX_LISTED);
        const same = wanted.trim().toLocaleLowerCase();
        const exact = found.filter((c) => c.text.toLocaleLowerCase() === same);
        const pick = exact.length > 0 ? exact : found;
        if (pick.length === 0)
          return failure(`No ${kind} of that page holds “${wanted}”.`);
        if (pick.length > 1) {
          return failure(
            `More than one ${kind} matches; give more of its text:\n${pick.slice(0, 10).map(line).join('\n')}`,
          );
        }
        const chosen = pick[0]!;
        const { anchor } = anchors.ensure(
          id,
          { kind, index: chosen.index, text: chosen.text },
          AGENT_ORIGIN,
        );
        const label = `${titleOf(id) || 'Untitled'}${ANCHOR_LABEL_SEPARATOR}${chosen.text}`;
        return text(`[${label}](${pageHref(id, anchor)})`);
      },
    ),
  );
}
