import { SEARCH_WORDS_NOTE } from '../search-scope.ts';
import {
  ConnectionId,
  daySpan,
  MATCH_END,
  MATCH_START,
  runState,
  worksAs,
  RunState,
  RunId,
  COPY_PAGE_SIZE,
  type Project,
  type RunLimitWait,
  type RunSearchHit,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { findProject, ProjectRef, projectName } from '../mcp-projects.ts';
import { ProjectError, type ProjectStore } from '../projects.ts';
import {
  askerOf,
  notRemoved,
  type Ask,
} from '../confirmations/confirmations.ts';
import type { AgentRuns } from './runs.ts';
import { REMOVED_TEXT, SENT_TEXT } from './session/told.ts';
import type { WorkingCopies } from './working-copies.ts';
import type { RunSearch } from './records/search.ts';

/** What the run tools search with: the host's word index of runs. */
export type RunFinder = Pick<RunSearch, 'search'> & {
  sender?: Pick<AgentRuns, 'sendInstructions'>;
  /** Resumes a run waiting for its plan's limit (`resume_run`). */
  resumer?: { resumeNow(id: string): Promise<{ title: string }> };
  /** A run's wait for its plan's limit, to say when it resumes (#1052). */
  waitOf?: (id: string) => RunLimitWait | null;
  copies?: Pick<WorkingCopies, 'list' | 'remove'>;
  /** Asks the user in the app before a copy goes (#1614). */
  ask?: Ask;
};

/** Most runs one `find_runs` lists. */
const MAX_FOUND = 50;

const text = (value: string, isError = false) => ({
  content: [{ type: 'text' as const, text: value }],
  ...(isError ? { isError } : {}),
});

/** A snippet's matches in **bold**, as the other search tools show them. */
const bold = (snippet: string) =>
  snippet.split(MATCH_START).join('**').split(MATCH_END).join('**');

/** Run tools for agents: find past runs by words, project, agent and state. */
export function registerRunTools(
  server: McpServer,
  search: RunFinder,
  projects: ProjectStore | undefined,
  actor?: { kind: string; runId?: string | null },
): void {
  const { sender } = search;
  if (sender)
    server.registerTool(
      'send_run_instructions',
      {
        title: 'Send updated project instructions to a run',
        description:
          'Send a working run its project’s current instructions, or tell it they were removed. Use the id from find_runs. If the run is waiting for an answer, the user must answer first.',
        inputSchema: { id: RunId },
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      async ({ id }) => {
        // An agent telling itself would only write to its own session.
        if (actor?.runId === id)
          return text('A run can’t send itself instructions.', true);
        const run = await sender.sendInstructions(id);
        const sent = run.told?.instructions
          ? `${SENT_TEXT} (version of ${run.told.at})`
          : REMOVED_TEXT;
        return text(`“${run.title}”: ${sent}`);
      },
    );
  if (search.copies) registerCopies(server, search.copies, search.ask, actor);
  if (search.resumer) registerResume(server, search.resumer, actor);
  server.registerTool(
    'find_runs',
    {
      title: 'Find agent runs',
      description: `Find coding agent runs started from Ariadne (Claude Code, Codex, Gemini CLI and others) by words in their prompts, replies and the agent’s messages, newest first. Returns each run’s title, id, state, agent and start time, with a snippet where the words matched in **bold**. Leave out query to list the newest. Give a project, an agent, a state, or after and before to keep to runs started in those days. ${SEARCH_WORDS_NOTE}`,
      inputSchema: {
        query: z.string().trim().max(200).optional(),
        project: ProjectRef.optional(),
        agent: ConnectionId.optional().describe(
          'Only runs on this agent connection, such as claude, codex, gemini, antigravity or copilot',
        ),
        state: RunState.optional().describe(
          'Only runs in this state: working, waiting (for a permission answer), limit (waiting for its plan’s usage limit to reset; it resumes by itself), review (changes wait for the user), queued, done, or failed',
        ),
        after: z.iso
          .date()
          .optional()
          .describe('Only runs started on this day (YYYY-MM-DD) or later.'),
        before: z.iso
          .date()
          .optional()
          .describe('Only runs started before this day (YYYY-MM-DD).'),
        limit: z.number().int().min(1).max(MAX_FOUND).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ query, project: ref, agent, state, after, before, limit }) => {
      let project: Project | undefined;
      try {
        project = ref === undefined ? undefined : findProject(projects, ref);
      } catch (error) {
        if (error instanceof ProjectError) return text(error.message, true);
        throw error;
      }
      const hits = search.search({
        query: query ?? '',
        limit: limit ?? 20,
        ...(project ? { projectId: project.id } : {}),
        ...(agent ? { connection: agent } : {}),
        ...(state ? { state } : {}),
        ...daySpan({ after, before }),
      });
      if (hits.length === 0)
        return text(
          `No runs${project ? ` in ${projectName(project)}` : ''}${
            query ? ` match “${query}”` : ''
          }.`,
        );
      return text(
        hits
          .map(
            (hit) =>
              `- ${hit.title} (id: ${hit.id}) · ${stateWords(hit, search.waitOf)} · ${hit.connection}${hit.identity ? ` · ${worksAs(hit.identity)}` : ''} · started ${hit.createdAt}${
                hit.snippet ? `\n  ${bold(hit.snippet)}` : ''
              }`,
          )
          .join('\n'),
      );
    },
  );
}

/** `resume_run`: resumes a run waiting for its plan's limit now (#1052). */
function registerResume(
  server: McpServer,
  resumer: NonNullable<RunFinder['resumer']>,
  actor: { runId?: string | null } | undefined,
): void {
  server.registerTool(
    'resume_run',
    {
      title: 'Resume a run waiting for its usage limit',
      description:
        'Resume an agent run that waits for its plan’s usage limit to reset (state limit in find_runs) now, instead of at the reset: it gets the reply that waited with it, or “continue”. If the plan is still out it waits again. Check find_limits first.',
      inputSchema: { id: RunId },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
    },
    async ({ id }) => {
      if (actor?.runId === id) return text('A run can’t resume itself.', true);
      try {
        const run = await resumer.resumeNow(id);
        return text(`Resumed “${run.title}”.`);
      } catch (error) {
        return text(
          error instanceof Error ? error.message : 'Could not resume it.',
          true,
        );
      }
    },
  );
}

/** A hit's state; a run waiting for its limit says when it resumes. */
function stateWords(hit: RunSearchHit, waitOf: RunFinder['waitOf']): string {
  const state = runState(hit);
  if (hit.status !== 'limited') return state;
  const retryAt = waitOf?.(hit.id)?.retryAt;
  return retryAt
    ? `${state} (waiting for its plan’s limit, resumes at ${retryAt} UTC)`
    : `${state} (waiting for its plan’s limit)`;
}

function registerCopies(
  server: McpServer,
  copies: NonNullable<RunFinder['copies']>,
  ask: Ask | undefined,
  actor: { kind: string } | undefined,
): void {
  server.registerTool(
    'list_working_copies',
    {
      title: 'List agent working copies',
      description: `List up to ${COPY_PAGE_SIZE} run working copies with run id, project, branch, path, size in bytes, creation time and Git state. When more is true, add ${COPY_PAGE_SIZE} to offset.`,
      inputSchema: { offset: z.number().int().nonnegative().default(0) },
      annotations: { readOnlyHint: true },
    },
    async ({ offset }) => text(JSON.stringify(await copies.list({ offset }))),
  );
  server.registerTool(
    'remove_working_copy',
    {
      title: 'Remove a pushed working copy',
      description:
        'Remove the working copy of a finished run only if its work was pushed and it has no local changes. Keeps the branch. Ariadne asks the user in the app first and removes it only after they click Remove; if they say no or do not answer, nothing is removed.',
      inputSchema: { id: RunId },
      annotations: { destructiveHint: true },
    },
    async ({ id }, extra) => {
      try {
        const [copy] = (await copies.list({ id })).copies;
        if (!copy) return text('There is no working copy for that run.', true);
        if (copy.busy || copy.problem !== null || copy.state === 'local')
          return text(
            copy.busy
              ? 'The run is still working. Nothing was removed.'
              : 'This copy has unpushed work or cannot be read. Nothing was removed; the user can review it in Settings › Agents.',
            true,
          );
        const answer = await ask?.(
          {
            title: `Remove the working copy of “${copy.title.slice(0, 100)}”?`,
            detail: `The folder ${copy.path} goes. Its branch ${copy.branch || '(none)'} stays. The folder cannot be brought back.`,
            action: 'Remove copy',
            asker: askerOf(actor),
          },
          extra.signal,
        );
        if (answer !== 'allowed')
          return text(notRemoved(answer ?? 'unanswered'), true);
        await copies.remove(id, 'agent');
        return text('Removed the working copy and kept the branch.');
      } catch (error) {
        return text(
          error instanceof Error ? error.message : 'Could not remove the copy.',
          true,
        );
      }
    },
  );
}
