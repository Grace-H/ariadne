// @vitest-environment happy-dom
import type { Task } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { typicalMs } from '../../../../../test-fixtures/timing.ts';
import { DEFAULT_TABLE } from './table-settings.ts';
import { NO_FILTERS } from './view-filters.ts';
import { columnChange, tableContent } from './task-columns.ts';
import type { TasksContext } from './tasks-context.ts';
import { task } from './tasks-test-setup.ts';

const A = '00000000-0000-4000-c000-00000000000a';
const B = '00000000-0000-4000-c000-00000000000b';

/** As much of the tasks view's context as the table reads. */
function contextOf(tasks: Task[], table = DEFAULT_TABLE): TasksContext {
  return {
    tasks,
    project: undefined,
    archivedProjects: () => [],
    sprints: [],
    milestones: [],
    labels: [],
    properties: [],
    filters: NO_FILTERS,
    today: () => '2026-12-09',
    pinned: new Set<string>(),
    table,
  } as Partial<TasksContext> as TasksContext;
}

describe('a change made in a task table cell', () => {
  it('keeps one day of a due date, and says so when it leaves the rest out', () => {
    const t = task('A', 'todo', 0);
    expect(columnChange('due', { start: '2027-01-04' }, t, [t])).toEqual({
      kind: 'fields',
      fields: { dueDate: '2027-01-04' },
      shown: { start: '2027-01-04' },
    });
    const range = columnChange(
      'due',
      { start: '2027-01-04T09:00', end: '2027-01-08' },
      t,
      [t],
    );
    expect(range).toMatchObject({
      fields: { dueDate: '2027-01-04' },
      shown: { start: '2027-01-04' },
      note: expect.stringContaining('one day'),
    });
    expect(columnChange('due', null, t, [t])).toMatchObject({
      fields: { dueDate: null },
    });
  });

  it('refuses a type or an epic the hierarchy does not allow', () => {
    const epic = { ...task('Combat', 'doing', 0), kind: 'epic' as const };
    const hit = { ...task('Hit boxes', 'todo', 0), parentId: epic.id };
    const draw = { ...task('Draw boxes', 'todo', 1), parentId: hit.id };
    const tasks = [epic, hit, draw];
    // Combat as a task would make Draw boxes a subtask's subtask.
    expect(columnChange('type', 'task', epic, tasks).kind).toBe('refused');
    // An epic leaves its parent: Hit boxes goes to the top.
    expect(columnChange('type', 'epic', hit, tasks)).toEqual({
      kind: 'fields',
      fields: { kind: 'epic', parentId: null },
    });
    expect(columnChange('epic', epic.id, epic, tasks).kind).toBe('refused');
  });

  it('refuses an epic from another project', () => {
    const epic = {
      ...task('Combat', 'doing', 0),
      kind: 'epic' as const,
      projectId: A,
    };
    const loose = { ...task('Menu music', 'todo', 0), projectId: B };
    const change = columnChange('epic', epic.id, loose, [epic, loose]);
    expect(change).toEqual({
      kind: 'refused',
      why: `${epic.key} is in another project.`,
    });
    const near = { ...loose, projectId: A };
    expect(columnChange('epic', epic.id, near, [epic, near])).toEqual({
      kind: 'fields',
      fields: { parentId: epic.id },
    });
  });
});

describe('the task table at scale', () => {
  it('lays out 10,000 tasks quickly, sorted or in board order', () => {
    // Keys from the task's own number: `task()` counts on across the files
    // a worker runs, so its `T-9999` could be any task here, and the search
    // below matches keys too.
    const tasks = Array.from({ length: 10_000 }, (_, i) => ({
      ...task(`Task ${i}`, i % 3 === 0 ? 'done' : 'todo', i),
      // Search also matches keys. Keep them independent of earlier tests' task counts.
      key: `T-${i + 10000}`,
      dueDate:
        i % 2 ? `2027-01-${String((i % 28) + 1).padStart(2, '0')}` : null,
    }));
    const plain = contextOf(tasks);
    expect(tableContent(plain).rows).toHaveLength(10_000);
    expect(typicalMs(() => tableContent(plain))).toBeLessThan(100);
    const sorted = contextOf(tasks, {
      ...DEFAULT_TABLE,
      sorts: [{ property: 'due', direction: 'descending' }],
    });
    expect(typicalMs(() => tableContent(sorted))).toBeLessThan(600);
    sorted.filters = {
      ...NO_FILTERS,
      search: 'Task 9999',
      filter: {
        join: 'and',
        items: [{ property: 'due', operator: 'is_not_empty' }],
      },
    };
    expect(tableContent(sorted).rows.map((row) => row.title)).toEqual([
      'Task 9999',
    ]);
  });
});
