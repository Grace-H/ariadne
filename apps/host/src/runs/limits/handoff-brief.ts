import { planItems, type RunEvent } from '@ariadne/contracts';
import { run } from '../../git.ts';
import { cap } from '../records/text.ts';

/*
 * The brief a run carries to another tool or account (#1053). Sessions
 * don't move between tools or sign-in folders, and Ariadne never copies a
 * tool's session or sign-in files, so the new tool starts a new session
 * told what happened from the run's own timeline: the prompt, the last
 * plan, the last messages, and the folder's Git state. The folder holds
 * the real state; the brief says so.
 */

/** Longest prompt kept. */
const MAX_PROMPT_CHARS = 8_000;
/** Longest plan kept. */
const MAX_PLAN_CHARS = 6_000;
/** Most of the last messages kept, and of each one. */
const MAX_MESSAGES = 8;
const MAX_MESSAGE_CHARS = 2_000;
/** Longest Git output kept, each of status and diff stat. */
const MAX_GIT_CHARS = 4_000;
/** How long each Git command may take. */
const GIT_TIMEOUT_MS = 10_000;

/** Claude Code's tool that hands its plan over in plan mode. */
const PLAN_TOOL = 'ExitPlanMode';

export interface BriefInput {
  /** The run's first events, oldest first: its prompt is among them. */
  first: readonly RunEvent[];
  /** Its latest events, oldest first. */
  last: readonly RunEvent[];
  /** The tool it worked with: "Claude Code". */
  from: string;
  /** Whether its plan's limit stopped it. */
  limited: boolean;
  /** The folder's Git state, when it is in a repository. */
  git: { status: string; diffStat: string } | undefined;
  /** What the user added, if anything. */
  text?: string | undefined;
}

/** What `ExitPlanMode` carries as its plan, if it can be read. */
function toolPlan(input: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(input);
    if (typeof parsed !== 'object' || parsed === null) return undefined;
    const plan: unknown = (parsed as Record<string, unknown>)['plan'];
    return typeof plan === 'string' ? plan : undefined;
  } catch {
    return undefined;
  }
}

/** The agent's latest plan: a plan-mode plan, or a message with a list. */
function lastPlan(events: readonly RunEvent[]): string | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index];
    if (event?.kind === 'tool' && event.name === PLAN_TOOL) {
      const plan = toolPlan(event.input);
      if (plan) return plan;
    }
    if (event?.kind === 'text' && planItems(event.text).length >= 2)
      return event.text;
  }
  return undefined;
}

/** The last things the user and the agent said, oldest first. */
function lastMessages(events: readonly RunEvent[]): string[] {
  const said: string[] = [];
  for (let index = events.length - 1; index >= 0; index--) {
    if (said.length >= MAX_MESSAGES) break;
    const event = events[index];
    if (!event) continue;
    const text = cap(
      event.kind === 'result' ? event.text : 'text' in event ? event.text : '',
      MAX_MESSAGE_CHARS,
    ).trim();
    if (!text) continue;
    if (event.kind === 'user') said.push(`The user: ${text}`);
    else if (
      event.kind === 'text' ||
      (event.kind === 'result' && !event.isError)
    )
      said.push(`The agent: ${text}`);
  }
  return said.reverse();
}

/** A fenced block that the text inside can't close. */
function fenced(text: string): string {
  const longest = Math.max(
    2,
    ...[...text.matchAll(/`+/g)].map((run) => run[0].length),
  );
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${text}\n${fence}`;
}

/** The brief, in Markdown, for the first message of the new session. */
export function handoffBrief(input: BriefInput): string {
  const prompt = input.first.find((event) => event.kind === 'user');
  const plan = lastPlan(input.last);
  const messages = lastMessages(input.last);
  const why = input.limited
    ? 'It stopped because its plan’s usage limit was reached.'
    : 'It stopped before this.';
  const parts = [
    `You are taking over a task that ${input.from} worked on in this folder. ${why} Its session can’t move to you, so this is what happened so far. The folder holds the real state: check the files before you go on, and don’t redo work that is already there.`,
  ];
  if (prompt)
    parts.push(`## The task\n\n${cap(prompt.text, MAX_PROMPT_CHARS)}`);
  if (plan) parts.push(`## The last plan\n\n${cap(plan, MAX_PLAN_CHARS)}`);
  if (messages.length > 0)
    parts.push(`## The last messages\n\n${messages.join('\n\n')}`);
  if (input.git)
    parts.push(
      `## The folder now\n\n\`git status --short\`:\n\n${fenced(cap(input.git.status.trim() || '(no changes)', MAX_GIT_CHARS))}\n\n\`git diff --stat\`:\n\n${fenced(cap(input.git.diffStat.trim() || '(no changes)', MAX_GIT_CHARS))}`,
    );
  parts.push(
    `## What to do now\n\n${input.text?.trim() || 'Continue the task where it stopped.'}`,
  );
  return parts.join('\n\n');
}

/** The folder's `git status` and diff stat; undefined outside a repository. */
export async function folderGit(
  folder: string,
): Promise<{ status: string; diffStat: string } | undefined> {
  const options = { timeout: GIT_TIMEOUT_MS };
  // A repository's config may name a program for Git to run: not here.
  const safe = ['-c', 'core.fsmonitor=false'];
  try {
    const status = await run(
      'git',
      [...safe, 'status', '--short'],
      folder,
      options,
    );
    // A repository with no commit yet has no diff to stat.
    const diffStat = await run(
      'git',
      [...safe, 'diff', '--stat', 'HEAD'],
      folder,
      options,
    ).catch(() => '');
    return { status, diffStat };
  } catch {
    // Not a repository, or no Git: the brief goes without.
    return undefined;
  }
}
