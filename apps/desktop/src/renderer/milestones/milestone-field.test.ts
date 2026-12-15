// @vitest-environment happy-dom
import type { Milestone, Task } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { TasksContext } from '../tasks/tasks-context.ts';
import { milestonePicker } from './milestone-field.ts';

const GAME = '00000000-0000-4000-a000-000000000001';
const BETA = '00000000-0000-4000-b000-000000000002';

const beta: Milestone = {
  id: BETA,
  projectId: GAME,
  name: 'Beta',
  description: '',
  targetDate: '2026-12-25',
  completedAt: null,
};

const task = (fields: Partial<Task> = {}): Task =>
  ({ key: 'T-1', projectId: GAME, milestoneId: null, ...fields }) as Task;

function context(milestones: Milestone[]) {
  const setFields = vi.fn();
  return {
    setFields,
    context: { milestones, setFields } as unknown as TasksContext,
  };
}

describe('milestonePicker', () => {
  it('has nothing to pick without a project or without milestones', () => {
    expect(
      milestonePicker(context([beta]).context, task({ projectId: null })),
    ).toBe(undefined);
    expect(milestonePicker(context([]).context, task())).toBe(undefined);
  });

  it('shows the task’s milestone and sets or clears it', () => {
    const { context: tasks, setFields } = context([beta]);
    const picker = milestonePicker(tasks, task({ milestoneId: BETA }));
    expect(picker?.value).toBe(BETA);
    expect(picker?.getAttribute('aria-label')).toBe('T-1 milestone');
    picker!.value = '';
    picker!.dispatchEvent(new Event('change'));
    expect(setFields).toHaveBeenCalledWith(expect.anything(), {
      milestoneId: null,
    });
    picker!.value = BETA;
    picker!.dispatchEvent(new Event('change'));
    expect(setFields).toHaveBeenLastCalledWith(expect.anything(), {
      milestoneId: BETA,
    });
  });
});
