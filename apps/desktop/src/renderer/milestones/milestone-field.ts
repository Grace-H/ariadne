import type { Task } from '@ariadne/contracts';
import { createPicker, type Picker } from '../picker/picker.ts';
import type { TasksContext } from '../tasks/tasks-context.ts';
import { milestoneChoices } from './milestone-text.ts';

/**
 * The milestone of its project a task counts towards, or none. Undefined
 * when there is nothing to pick: no project, or no milestone in it.
 */
export function milestonePicker(
  context: TasksContext,
  task: Task,
): Picker | undefined {
  const choices = milestoneChoices(context.milestones, task);
  if (!task.projectId || choices.length === 1) return undefined;
  const select = createPicker({
    className: 'task-milestone-select',
    choices,
    value: task.milestoneId ?? '',
  });
  select.dataset.focusKey = 'detail:milestone';
  select.setAttribute('aria-label', `${task.key} milestone`);
  select.addEventListener('change', () =>
    context.setFields(task, { milestoneId: select.value || null }),
  );
  return select;
}
