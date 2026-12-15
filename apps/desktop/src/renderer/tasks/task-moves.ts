import {
  descendantsOf,
  placeAt,
  statusKeyOf,
  TASK_STATUSES,
  type ProjectTaskStatus,
  type SubtasksOnDone,
  type Task,
  type TaskStatus,
  TASK_STATUS_LABELS,
} from '@ariadne/contracts';

import { targetStatusId } from '../task-statuses/statuses.ts';

export const STATUS_LABELS = TASK_STATUS_LABELS;

/**
 * Where a move goes within a project's own statuses: the status asked for,
 * if any (the index then counts the tasks in it, else those in the stage),
 * and every status projects set, which tell where a task lands by stage.
 */
interface StatusMove {
  statusId?: string | undefined;
  stored: readonly ProjectTaskStatus[];
}

/** Board order, as the host lists tasks: by status, then position. */
export function boardOrder(a: Task, b: Task): number {
  return (
    TASK_STATUSES.indexOf(a.status) - TASK_STATUSES.indexOf(b.status) ||
    a.position - b.position
  );
}

/** Tasks per status, each in position order. */
export function groupByStatus(
  tasks: readonly Task[],
): Record<TaskStatus, Task[]> {
  const columns: Record<TaskStatus, Task[]> = { todo: [], doing: [], done: [] };
  for (const task of tasks) columns[task.status].push(task);
  for (const status of TASK_STATUSES) {
    columns[status].sort((a, b) => a.position - b.position);
  }
  return columns;
}

/**
 * The tasks after moving `id` to `index` within `status`, placed the way the
 * host places them: the index counts the other tasks in that status, and
 * the task takes a position between its new neighbours (`placeAt`).
 */
export function planMove(
  tasks: readonly Task[],
  id: string,
  status: TaskStatus,
  index: number,
): Task[] {
  return planMoveTo(tasks, id, { status, index });
}

/**
 * Where moving `task` to `to` lands (`at`, counted among the other tasks of
 * the status named, else of the stage) and whether that changes nothing.
 */
export function moveAt(
  tasks: readonly Task[],
  task: Task,
  to: {
    status: TaskStatus;
    index?: number | undefined;
    statusId?: string | undefined;
  },
): { at: number; unchanged: boolean } {
  const among = (key: string | undefined, stage: TaskStatus) =>
    key === undefined
      ? groupByStatus(tasks)[stage]
      : tasks
          .filter((t) => statusKeyOf(t) === key)
          .sort((a, b) => a.position - b.position);
  const others = among(to.statusId, to.status).filter((t) => t.id !== task.id);
  const at = Math.min(to.index ?? others.length, others.length);
  const now = among(
    to.statusId === undefined ? undefined : statusKeyOf(task),
    task.status,
  ).indexOf(task);
  const unchanged =
    task.status === to.status &&
    (to.statusId === undefined || statusKeyOf(task) === to.statusId) &&
    (to.index === undefined || now === at);
  return { at, unchanged };
}

/** Where a task goes: a stage, and the status of a project it takes there. */
export interface Destination extends Partial<StatusMove> {
  status: TaskStatus;
  index: number;
}

/**
 * Like `planMove`, to a status a project set for itself when `statusId` is
 * named: the index then counts the tasks in that status, as the host does.
 */
function planMoveTo(
  tasks: readonly Task[],
  id: string,
  { status, index, ...move }: Destination,
): Task[] {
  const moved = tasks.find((task) => task.id === id);
  if (!moved) return [...tasks];
  const statusId = move.stored
    ? targetStatusId(moved, status, move.statusId, move.stored)
    : undefined;
  // With a status named, the index counts the tasks in it, as the host does.
  const rest = tasks.filter((task) => task.id !== id);
  const others =
    move.statusId === undefined
      ? groupByStatus(rest)[status]
      : rest
          .filter((task) => statusKeyOf(task) === move.statusId)
          .sort((a, b) => a.position - b.position);
  const at = Math.min(index, others.length);
  const stays =
    moved.status === status &&
    statusKeyOf(moved) === statusKeyOf({ status, statusId }) &&
    (others[at - 1]?.position ?? -Infinity) < moved.position &&
    moved.position < (others[at]?.position ?? Infinity);
  if (stays) return [...tasks];
  const { position, shifted } = placeAt(others, at);
  return tasks.map((task) => {
    if (task.id === id) {
      const next: Task = {
        ...task,
        ...(statusId !== undefined && { statusId }),
        status,
        position,
      };
      if (statusId === undefined) delete next.statusId;
      return next;
    }
    const shift = shifted.get(task.id);
    return shift === undefined ? task : { ...task, position: shift };
  });
}

/**
 * Like `planMove`, and with `subtasks: 'done'` also moves every open task
 * inside `id` to the end of Done in board order, as the host does.
 */
export function planMoveWithSubtasks(
  tasks: readonly Task[],
  id: string,
  status: TaskStatus,
  index: number,
  subtasks: SubtasksOnDone | undefined,
): Task[] {
  return planMoveToWithSubtasks(tasks, id, { status, index }, subtasks);
}

/** `planMoveWithSubtasks` to a `Destination`, as `planMoveTo` goes. */
export function planMoveToWithSubtasks(
  tasks: readonly Task[],
  id: string,
  to: Destination,
  subtasks: SubtasksOnDone | undefined,
): Task[] {
  let planned = planMoveTo(tasks, id, to);
  if (to.status !== 'done' || subtasks !== 'done') return planned;
  const order = (task: Task) => TASK_STATUSES.indexOf(task.status);
  const open = descendantsOf(tasks, id)
    .filter((task) => task.status !== 'done')
    .sort((a, b) => order(a) - order(b) || a.position - b.position);
  for (const task of open) {
    planned = planMoveTo(planned, task.id, {
      status: 'done',
      index: Number.MAX_SAFE_INTEGER,
      ...(to.stored && { stored: to.stored }),
    });
  }
  return planned;
}

/** Open tasks inside `id`, at any depth. */
export function openInside(tasks: readonly Task[], id: string): Task[] {
  return descendantsOf(tasks, id).filter((task) => task.status !== 'done');
}

/**
 * Where a card dropped at height `y` lands, given the vertical middles of the
 * other cards in that column, top to bottom.
 */
export function dropIndex(middles: readonly number[], y: number): number {
  let index = 0;
  while (index < middles.length && (middles[index] ?? 0) < y) index += 1;
  return index;
}

/**
 * `tasks` with each task in `changed` put in its place, and the ones the
 * host made along (the next copy of a repeating task) added at the end.
 */
export function withChanged(
  tasks: readonly Task[],
  changed: readonly Task[],
): Task[] {
  const byId = new Map(changed.map((task) => [task.id, task]));
  return [
    ...tasks.map((task) => byId.get(task.id) ?? task),
    ...addedTasks(tasks, changed),
  ];
}

/**
 * What a move's answer still brings when a later move is already on
 * screen: the copies it made, and the repeat each finished task handed on.
 */
export function copiesAndRepeats(
  tasks: readonly Task[],
  changed: readonly Task[],
): Task[] {
  const byId = new Map(changed.map((task) => [task.id, task]));
  return [
    ...tasks.flatMap((task) => {
      const answer = byId.get(task.id);
      return answer &&
        JSON.stringify(answer.repeat) !== JSON.stringify(task.repeat)
        ? [{ ...task, repeat: answer.repeat }]
        : [];
    }),
    ...addedTasks(tasks, changed),
  ];
}

/** The tasks in `changed` that `tasks` does not hold yet. */
function addedTasks(tasks: readonly Task[], changed: readonly Task[]): Task[] {
  const known = new Set(tasks.map((task) => task.id));
  return changed.filter((task) => !known.has(task.id));
}

/**
 * `task` with the fields a change of fields set on the host (`changed`):
 * priority, due date, labels, kind, parent, sprint, milestone, custom fields,
 * blockers, repeat and reminder, and only those. Its status may have moved
 * since, in a call still on its way.
 */
export function withFields(task: Task, changed: Task): Task {
  return {
    ...task,
    priority: changed.priority,
    dueDate: changed.dueDate,
    labels: changed.labels,
    kind: changed.kind,
    parentId: changed.parentId,
    sprintId: changed.sprintId,
    milestoneId: changed.milestoneId,
    fieldValues: changed.fieldValues,
    blockedBy: changed.blockedBy,
    repeat: changed.repeat,
    remindAt: changed.remindAt,
  };
}
