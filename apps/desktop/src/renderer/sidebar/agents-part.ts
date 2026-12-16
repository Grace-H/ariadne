/**
 * The Agents part of a sidebar (#1221): the runs that wait on the user by
 * name, at most five with what each asks, then one row each for Working,
 * Failed and Idle with a count. The section is as tall with 3 runs as with
 * 300, since the counts come from the host and only the waiting few are
 * named. A count row opens Agent runs on that state, and + starts a run in
 * the project.
 */
import {
  type Project,
  type RunAsk,
  type RunState,
  type RunSummary,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { createCountBadge } from '../count-badge.ts';
import { countWords } from '../needs-you/count.ts';
import { icon, type IconName } from '../icons.ts';
import { fillNavRow } from '../nav-row.ts';
import { plural } from '../plural.ts';

/** What a row of the Agents part does when it is pressed. */
export interface AgentActions {
  /** Shows Agent runs, as it was left. */
  openRuns(): void;
  /** Shows Agent runs with only the runs in `state` listed. */
  openRunsIn(state: RunState): void;
  openRun(id: string): void;
  /** Opens the form for a new run in `project`. */
  startRun(project: Project): void;
  /** Shows Needs you, which lists everything that waits. */
  openNeedsYou(): void;
}

/** What the part reads: what the host counted, once it has answered. */
export interface AgentsState {
  summary: RunSummary | undefined;
}

/** The state rows, in order: where they go, their words and their icon. */
const STATE_ROWS: readonly {
  state: RunState;
  label: string;
  icon: IconName;
  hint: string;
  /** Shown only when there are some: it is rare and not worth a row of its own. */
  rare?: true;
}[] = [
  {
    state: 'working',
    label: 'Working',
    icon: 'statusDoing',
    hint: 'Runs at work now',
  },
  {
    state: 'queued',
    label: 'Queued',
    icon: 'statusBacklog',
    hint: 'Runs waiting for their turn',
    rare: true,
  },
  {
    state: 'failed',
    label: 'Failed',
    icon: 'statusCancelled',
    hint: 'Runs that stopped on an error',
  },
  {
    state: 'done',
    label: 'Idle',
    icon: 'statusDone',
    hint: 'Runs that finished or were stopped',
  },
];

/** What a waiting run asks, in a few words. */
export function askText(ask: RunAsk): string {
  if (ask.kind === 'review') return 'Work to review';
  return ask.tool ? `Wants to use ${ask.tool}` : 'Asks to use a tool';
}

/** A run that waits on the user: its name, and what it asks under it. */
function waitingRow(
  run: RunSummary['waiting'][number],
  actions: AgentActions,
): HTMLElement {
  const title = run.title.trim() || 'Untitled run';
  const ask = askText(run.ask);
  const row = button('', () => actions.openRun(run.id));
  row.className = 'nav-row part-row agent-row';
  row.append(
    icon('agents'),
    el(
      'span',
      { className: 'agent-text' },
      el('span', { className: 'nav-label', textContent: title }),
      el('span', { className: 'part-note', textContent: ask }),
    ),
  );
  row.title = `${title}\n${ask}`;
  row.dataset['focusKey'] = `agent:${run.id}`;
  // What it asks is part of what the row says.
  row.setAttribute('aria-description', ask);
  return row;
}

function stateRow(
  { state, label, icon: name, hint }: (typeof STATE_ROWS)[number],
  count: number | undefined,
  actions: AgentActions,
): HTMLElement {
  const row = button('', () => actions.openRunsIn(state));
  row.className = 'nav-row part-row';
  fillNavRow(row, name, label);
  row.title = `${hint}. Press to list them in Agent runs.`;
  row.dataset['focusKey'] = `agents:${state}`;
  createCountBadge(row, 'row').set(
    count === undefined
      ? undefined
      : {
          kind: 'open',
          value: count,
          words: plural(count, 'run'),
        },
  );
  return row;
}

/** The heading: its name opens Agent runs, a pill shows what waits, + starts a run. */
function head(
  project: Project,
  summary: RunSummary | undefined,
  actions: AgentActions,
): HTMLElement {
  const open = button('Agents', actions.openRuns);
  open.className = 'section-fold';
  open.title = 'Open Agent runs';
  open.dataset['focusKey'] = 'agents:open';
  if (summary)
    createCountBadge(open, 'row').set({
      kind: 'waiting',
      value: summary.waitingTotal,
      words: countWords(summary.waitingTotal),
    });
  const title = el('h2', { className: 'sidebar-heading' }, open);
  title.dataset['dotAfter'] = '';
  const add = button('', () => actions.startRun(project));
  add.className = 'section-add';
  add.append(icon('plus'));
  add.setAttribute('aria-label', 'New agent run');
  add.title = 'New agent run in this project';
  add.dataset['focusKey'] = 'agents:add';
  const heading = el('div', { className: 'section-head' }, title, add);
  heading.dataset['working'] = `project:${project.id}`;
  return heading;
}

/** The Agents section of `project`. */
export function drawAgents(
  project: Project,
  { summary }: AgentsState,
  actions: AgentActions,
): HTMLElement {
  const rows: HTMLElement[] = [];
  for (const run of summary?.waiting ?? []) rows.push(waitingRow(run, actions));
  const more = (summary?.waitingTotal ?? 0) - (summary?.waiting.length ?? 0);
  if (more > 0) {
    const row = button('', actions.openNeedsYou);
    row.className = 'nav-row part-row';
    fillNavRow(row, 'inbox', `${more.toLocaleString('en')} more waiting`);
    row.title = 'Show everything that waits on you in Needs you';
    row.dataset['focusKey'] = 'agents:more';
    rows.push(row);
  }
  for (const spec of STATE_ROWS) {
    const count = summary?.counts[spec.state];
    if (spec.rare && !count) continue;
    rows.push(stateRow(spec, count, actions));
  }
  const list = el('div', { className: 'part-rows' }, ...rows);
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Agents');
  return el(
    'div',
    { className: 'part-section part-agents' },
    head(project, summary, actions),
    list,
  );
}

/** What changes the drawing, as a string, so the part draws again only then. */
export function agentsKey({ summary }: AgentsState): string {
  return summary ? JSON.stringify(summary) : 'loading';
}
