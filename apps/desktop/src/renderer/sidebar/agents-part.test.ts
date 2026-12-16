// @vitest-environment happy-dom
import type { Project, RunSummary } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { askText, drawAgents } from './agents-part.ts';

const project = { id: 'orchid', name: 'Orchid' } as Project;

const RUN = '00000000-0000-4000-8000-000000000001';
const RUN_2 = '00000000-0000-4000-8000-000000000002';

const summary = (
  parts: Partial<Omit<RunSummary, 'counts'>> & {
    counts?: Partial<RunSummary['counts']>;
  } = {},
): RunSummary => ({
  waiting: parts.waiting ?? [],
  waitingTotal: parts.waitingTotal ?? parts.waiting?.length ?? 0,
  counts: {
    working: 0,
    waiting: 0,
    limit: 0,
    review: 0,
    queued: 0,
    done: 0,
    failed: 0,
    ...parts.counts,
  },
});

function draw(state: RunSummary | undefined) {
  const actions = {
    openRuns: vi.fn(),
    openRunsIn: vi.fn(),
    openRun: vi.fn(),
    startRun: vi.fn(),
    openNeedsYou: vi.fn(),
  };
  const element = drawAgents(project, { summary: state }, actions);
  document.body.replaceChildren(element);
  const rows = () =>
    [...element.querySelectorAll<HTMLButtonElement>('.part-row')].map(
      (row) => row.querySelector('.nav-label')?.textContent,
    );
  return { element, actions, rows };
}

const waitingRun = (
  id: string,
  title: string,
  ask: RunSummary['waiting'][0]['ask'],
) => ({
  id,
  title,
  harness: 'claude' as const,
  ask,
});

describe('the Agents part', () => {
  it('names the agents that wait, with what each asks, above the state rows', () => {
    const { element, rows, actions } = draw(
      summary({
        waiting: [
          waitingRun(RUN, 'Fix the build', {
            kind: 'permission',
            tool: 'Bash',
          }),
          waitingRun(RUN_2, 'Tidy the docs', { kind: 'review' }),
        ],
        counts: { working: 3, failed: 1, done: 22 },
      }),
    );
    expect(rows()).toEqual([
      'Fix the build',
      'Tidy the docs',
      'Working',
      'Failed',
      'Idle',
    ]);
    const notes = [...element.querySelectorAll('.part-note')].map(
      (note) => note.textContent,
    );
    expect(notes).toEqual(['Wants to use Bash', 'Work to review']);
    element
      .querySelector<HTMLButtonElement>(
        '[data-focus-key="agent:' + RUN_2 + '"]',
      )!
      .click();
    expect(actions.openRun).toHaveBeenCalledWith(RUN_2);
  });

  it('is as tall with 3 agents as with 300: counts, not rows', () => {
    const few = draw(summary({ counts: { done: 3 } }));
    const fewRows = few.rows().length;
    const many = draw(
      summary({ counts: { working: 40, failed: 30, done: 230 } }),
    );
    expect(many.rows()).toHaveLength(fewRows);
    const counts = [...many.element.querySelectorAll('.part-rows .count')].map(
      (count) => count.textContent,
    );
    expect(counts).toEqual(['40', '30', '99+']);
  });

  it('shows nothing at zero but keeps the rows, so the section keeps its height', () => {
    const { element, rows } = draw(summary());
    expect(rows()).toEqual(['Working', 'Failed', 'Idle']);
    for (const count of element.querySelectorAll<HTMLElement>('.count'))
      expect(count.hidden).toBe(true);
  });

  it('draws the rows without counts while the host has not answered', () => {
    const { element, rows } = draw(undefined);
    expect(rows()).toEqual(['Working', 'Failed', 'Idle']);
    expect(
      [...element.querySelectorAll<HTMLElement>('.count')].every(
        (c) => c.hidden,
      ),
    ).toBe(true);
  });

  it('opens Agent runs on a state from its count row', () => {
    const { element, actions } = draw(
      summary({ counts: { working: 2, failed: 1, done: 5 } }),
    );
    element
      .querySelector<HTMLButtonElement>('[data-focus-key="agents:failed"]')!
      .click();
    expect(actions.openRunsIn).toHaveBeenCalledWith('failed');
    element
      .querySelector<HTMLButtonElement>('[data-focus-key="agents:done"]')!
      .click();
    expect(actions.openRunsIn).toHaveBeenCalledWith('done');
  });

  it('adds a Queued row only while runs are queued', () => {
    expect(draw(summary({ counts: { queued: 2 } })).rows()).toEqual([
      'Working',
      'Queued',
      'Failed',
      'Idle',
    ]);
  });

  it('opens Agent runs from the heading and starts a run from +', () => {
    const { element, actions } = draw(summary());
    element
      .querySelector<HTMLButtonElement>('[data-focus-key="agents:open"]')!
      .click();
    expect(actions.openRuns).toHaveBeenCalledOnce();
    const add = element.querySelector<HTMLButtonElement>(
      '[data-focus-key="agents:add"]',
    )!;
    expect(add.getAttribute('aria-label')).toBe('New agent run');
    add.click();
    expect(actions.startRun).toHaveBeenCalledWith(project);
  });

  it('puts a bright pill on the heading only when something waits', () => {
    const quiet = draw(summary({ counts: { working: 4 } }));
    const pill = (element: HTMLElement) =>
      element.querySelector<HTMLElement>('.section-fold .count');
    expect(pill(quiet.element)?.hidden).toBe(true);
    const waiting = draw(
      summary({
        waiting: [waitingRun(RUN, 'Fix', { kind: 'review' })],
        counts: { review: 1 },
      }),
    );
    const shown = pill(waiting.element)!;
    expect(shown.hidden).toBe(false);
    expect(shown.classList.contains('count-waiting')).toBe(true);
    expect(shown.textContent).toBe('1');
  });

  it('says how many more wait beyond those named, and opens Needs you', () => {
    const named = Array.from({ length: 5 }, (_, i) =>
      waitingRun(`00000000-0000-4000-8000-00000000010${i}`, `Run ${i}`, {
        kind: 'review',
      }),
    );
    const { element, rows, actions } = draw(
      summary({ waiting: named, waitingTotal: 8, counts: { review: 8 } }),
    );
    expect(rows().slice(0, 6)).toEqual([
      'Run 0',
      'Run 1',
      'Run 2',
      'Run 3',
      'Run 4',
      '3 more waiting',
    ]);
    element
      .querySelector<HTMLButtonElement>('[data-focus-key="agents:more"]')!
      .click();
    expect(actions.openNeedsYou).toHaveBeenCalledOnce();
  });

  it('words what a run asks', () => {
    expect(askText({ kind: 'permission', tool: 'Write' })).toBe(
      'Wants to use Write',
    );
    expect(askText({ kind: 'permission', tool: '' })).toBe(
      'Asks to use a tool',
    );
    expect(askText({ kind: 'review' })).toBe('Work to review');
  });
});
