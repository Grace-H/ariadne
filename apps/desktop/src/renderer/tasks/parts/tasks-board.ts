import type { TaskControls } from '../task-controls.ts';
import type { Task } from '@ariadne/contracts';
import { columnKeyOf } from '../../task-statuses/statuses.ts';
import {
  boardStatuses,
  scoped,
  findTask,
  statusCount,
  type TasksContext,
} from '../tasks-context.ts';
import { lanesOf, listGroups, type ListGroup } from '../task-groups.ts';

export function epicLanes(
  context: TasksContext,
  controls: TaskControls,
  fill: (group: ListGroup, count: string, lane: string) => HTMLElement,
) {
  const groups = listGroups(context);

  // Index once. Walking every task again for every lane costs more than
  // drawing the cards themselves on a long board.
  const ids = lanesOf(context.tasks);
  const totals = new Map<string, number>();
  const statuses = boardStatuses(context);
  for (const task of scoped(context)) {
    if (task.kind === 'epic') continue;
    const key = ids.get(task.id) + '/' + columnKeyOf(task, statuses);
    totals.set(key, (totals.get(key) ?? 0) + 1);
  }
  const columns = new Map<string, Task[]>();
  const wanted = new Set<string>();
  for (const group of groups)
    for (const task of group.tasks) {
      const id = ids.get(task.id) ?? 'none';
      wanted.add(id);
      if (task.kind === 'epic') continue;
      const key = id + '/' + group.key;
      const tasks = columns.get(key) ?? [];
      tasks.push(task);
      columns.set(key, tasks);
    }
  const lanes = context.tasks
    .filter((t) => t.kind === 'epic' && wanted.has(t.id))
    .map((t) => t.id);
  if (wanted.has('none')) lanes.push('none');
  /** One row of a grouped board: the epic, its progress, and its columns. */
  function lane(id: string): HTMLElement {
    const { tasks } = context;
    const epic = findTask(tasks, id);
    const section = document.createElement('section');
    section.className = 'task-lane';
    section.dataset.lane = id;
    const head = document.createElement('div');
    head.className = 'task-lane-head';
    const title = document.createElement('h2');
    title.id = `lane-${id}`;
    if (epic) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'task-lane-open';
      open.dataset.focusKey = `${epic.id}:lane`;
      const key = document.createElement('span');
      key.className = 'task-key';
      key.textContent = epic.key;
      const name = document.createElement('span');
      name.textContent = epic.title || 'Untitled';
      open.append(key, name);
      open.addEventListener('click', () =>
        context.run(context.openTask(epic.id)),
      );
      title.append(open);
      head.append(title, ...controls.treeBadges(epic));
      if (epic.status === 'done') section.dataset.done = 'true';
    } else {
      title.textContent = 'No epic';
      head.append(title);
    }
    const row = document.createElement('div');
    row.className = 'task-lane-columns';

    row.append(
      ...groups.map((group) => {
        const tasks = columns.get(id + '/' + group.key) ?? [];
        return fill(
          { ...group, tasks, adds: false },
          statusCount(
            context,
            tasks.length,
            totals.get(id + '/' + group.key) ?? 0,
          ),
          id,
        );
      }),
    );
    section.setAttribute('aria-labelledby', title.id);
    section.append(head, row);
    return section;
  }
  return lanes.map(lane);
}
