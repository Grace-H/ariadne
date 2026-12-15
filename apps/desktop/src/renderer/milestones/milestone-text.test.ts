import type { Milestone, Task } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import {
  milestoneChoices,
  milestoneFilterOptions,
  milestoneOrder,
  milestoneTallies,
  milestoneTiming,
} from './milestone-text.ts';

const GAME = '00000000-0000-4000-a000-000000000001';
const OTHER = '00000000-0000-4000-a000-000000000002';
const id = (n: number) =>
  `00000000-0000-4000-b000-${String(n).padStart(12, '0')}`;

const milestone = (
  n: number,
  name: string,
  targetDate: string,
  fields: Partial<Milestone> = {},
): Milestone => ({
  id: id(n),
  projectId: GAME,
  name,
  description: '',
  targetDate,
  completedAt: null,
  ...fields,
});

const task = (fields: Partial<Task>): Task =>
  ({
    status: 'todo',
    kind: 'task',
    projectId: GAME,
    milestoneId: null,
    ...fields,
  }) as Task;

describe('milestoneTallies', () => {
  it('counts tasks done and all per milestone, leaving epics and archived tasks out', () => {
    const tallies = milestoneTallies([
      task({ milestoneId: id(1), status: 'done' }),
      task({ milestoneId: id(1) }),
      task({ milestoneId: id(1), kind: 'epic' }),
      task({ milestoneId: id(1), archived: true }),
      task({ milestoneId: id(2), status: 'done' }),
      task({}),
    ]);
    expect(tallies.get(id(1))).toEqual({ done: 1, total: 2 });
    expect(tallies.get(id(2))).toEqual({ done: 1, total: 1 });
    expect(tallies.size).toBe(2);
  });
});

describe('milestoneTiming and milestoneOrder', () => {
  const today = '2026-12-15';
  it('says when it is due, that it is overdue, or when it was completed', () => {
    expect(milestoneTiming(milestone(1, 'A', '2026-12-16'), today)).toBe(
      'Due Tomorrow',
    );
    expect(milestoneTiming(milestone(1, 'A', '2026-12-10'), today)).toMatch(
      /^Overdue, .*10/,
    );
    expect(
      milestoneTiming(
        milestone(1, 'A', '2026-12-10', {
          completedAt: '2026-12-14T09:00:00.000Z',
        }),
        today,
      ),
    ).toBe('Completed Yesterday');
  });

  it('lists open milestones by day, then the completed ones', () => {
    const list = milestoneOrder([
      milestone(1, 'Done early', '2026-01-01', {
        completedAt: '2026-01-02T00:00:00.000Z',
      }),
      milestone(2, 'Later', '2027-02-01'),
      milestone(3, 'Soon', '2026-12-20'),
    ]);
    expect(list.map((m) => m.name)).toEqual(['Soon', 'Later', 'Done early']);
  });
});

describe('milestone choices', () => {
  const list = [
    milestone(1, 'Beta', '2027-03-01'),
    milestone(2, 'Alpha', '2026-12-31', {
      completedAt: '2026-12-01T00:00:00.000Z',
    }),
    milestone(3, 'Elsewhere', '2026-12-01', { projectId: OTHER }),
  ];

  it('offers a task its own project’s milestones by day, and none', () => {
    expect(
      milestoneChoices(list, { projectId: GAME, milestoneId: null }).map(
        (c) => c.text,
      ),
    ).toEqual(['No milestone', 'Alpha (completed)', 'Beta']);
  });

  it('still shows a milestone the list no longer has, but does not offer it', () => {
    const shown = milestoneChoices([], { projectId: GAME, milestoneId: id(9) });
    expect(shown.at(-1)).toEqual({
      value: id(9),
      text: 'Milestone',
      disabled: true,
    });
  });

  it('names a milestone with its project among every project’s tasks', () => {
    const projects = [
      { id: GAME, name: 'Game' },
      { id: OTHER, name: 'Other' },
    ];
    expect(milestoneFilterOptions(list, projects, undefined)).toEqual([
      ['any', 'Any milestone'],
      ['none', 'No milestone'],
      [id(3), 'Elsewhere (Other)'],
      [id(2), 'Alpha (Game)'],
      [id(1), 'Beta (Game)'],
    ]);
    expect(
      milestoneFilterOptions(list, projects, GAME).map((o) => o[1]),
    ).toEqual(['Any milestone', 'No milestone', 'Alpha', 'Beta']);
  });
});
