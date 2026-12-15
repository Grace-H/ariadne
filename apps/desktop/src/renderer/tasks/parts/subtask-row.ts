import { placementProblem, type Task } from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { statusMark } from '../../task-marks/task-marks.ts';
import type { TaskControls } from '../task-controls.ts';
import { statusesOfTask, type TasksContext } from '../tasks-context.ts';

/** True when a new task could go inside `task`. */
export function canHoldTasks(tasks: readonly Task[], task: Task): boolean {
  const probe = '00000000-0000-4000-8000-000000000000';
  return (
    placementProblem(
      [...tasks, { id: probe, key: 'T-0', kind: 'task', parentId: null }],
      probe,
      { kind: 'task', parentId: task.id },
    ) === undefined
  );
}

/** A row for a task inside the open one: status circle, key and title. */
export function subtaskRow(
  child: Task,
  {
    context,
    controls,
    open: openChild,
  }: { context: TasksContext; controls: TaskControls; open: () => void },
): HTMLLIElement {
  const item = el('li');
  item.dataset.status = child.status;
  const status = statusMark(
    child,
    (to, statusId) => context.move(child.id, to, undefined, { statusId }),
    statusesOfTask(context, child),
  );
  status.dataset.focusKey = `sub:${child.id}:status`;
  const open = el('button', { type: 'button' });
  open.className = 'task-subtask-open';
  open.dataset.focusKey = `sub:${child.id}:open`;
  const key = el('span', { className: 'task-key', textContent: child.key });
  const title = el('span', { textContent: child.title || 'Untitled' });
  open.append(key, title);
  open.addEventListener('click', openChild);
  item.append(status, open, ...controls.treeBadges(child, false));
  return item;
}
