import {
  insideAny,
  MAX_TASK_LABELS,
  type BulkTaskChange,
  type Task,
} from '@ariadne/contracts';
import { randomUUID } from 'node:crypto';
import type { WorkspaceDb } from '../db/index.ts';
import { RpcError } from '../rpc.ts';
import { TaskError, type TaskStore } from './store.ts';
import { boardOrder } from './store/rows.ts';
import type { Trashed } from './trash.ts';
import {
  restoreTasks,
  sameValue,
  taskDiffs,
  type TaskRestore,
} from './task-undo.ts';

/** How many changes can still be undone; older ones are forgotten. */
const KEPT_UNDOS = 20;

/** What one change to several tasks did. */
export interface BulkResult {
  /** Every task that changed, the copies repeating tasks left included. */
  changed: Task[];
  /** What takes it back, or null when nothing changed. */
  undo: string | null;
}

/**
 * Changes and deletes several tasks at once, all or nothing, and takes a
 * change back as one step. What undoes a change lives in memory: the host
 * keeps the last few until it stops.
 */
export class BulkTaskChanges {
  #db: WorkspaceDb;
  #tasks: TaskStore;
  #undos = new Map<string, Omit<TaskRestore, 'origin'>>();

  constructor({ db, tasks }: { db: WorkspaceDb; tasks: TaskStore }) {
    this.#db = db;
    this.#tasks = tasks;
  }

  /**
   * Makes `change` to every task in `ids`, in board order, so tasks moved to
   * another status keep their order there. One the change cannot apply to
   * refuses all of it, with the task's key in the message.
   */
  change(
    ids: readonly string[],
    change: BulkTaskChange,
    origin?: unknown,
  ): BulkResult {
    const before = this.#tasks.all();
    const targets = this.#targets(before, ids);
    // A parent brings its subtasks into a project; a subtask moved first
    // would leave a parent still in the old one.
    const moved =
      change.field === 'project'
        ? targets.filter((task) => !insideAny(before, task.id, new Set(ids)))
        : targets;
    changeMany(this.#tasks, moved, (task) =>
      applyChange(this.#tasks, task, change, origin),
    );
    const after = this.#tasks.all();
    const was = new Map(before.map((t) => [t.id, t]));
    const changed = after.filter((t) => !sameValue(was.get(t.id), t));
    const changes = taskDiffs(before, after, new Set(ids));
    const copies = after.filter((t) => !was.has(t.id)).map((t) => t.id);
    if (changes.length === 0 && copies.length === 0)
      return { changed, undo: null };
    const undo = randomUUID();
    this.#undos.set(undo, { changes, copies });
    for (const old of this.#undos.keys()) {
      if (this.#undos.size <= KEPT_UNDOS) break;
      this.#undos.delete(old);
    }
    return { changed, undo };
  }

  /**
   * Takes back change `undo`: each field it set that still holds what it
   * set. A change can be undone once.
   */
  undo(undo: string, origin?: unknown): void {
    const restore = this.#undos.get(undo);
    if (!restore)
      throw new TaskError(
        'That change can no longer be undone. Change the tasks back by hand.',
      );
    restoreTasks({ db: this.#db, tasks: this.#tasks }, { ...restore, origin });
    this.#undos.delete(undo);
  }

  /** Moves every task in `ids`, and the tasks inside them, to the trash. */
  delete(ids: readonly string[], origin?: unknown): Trashed {
    const targets = this.#targets(this.#tasks.all(), ids);
    return this.#tasks.trash.put(
      targets.map((task) => task.id),
      origin,
    );
  }

  /** The tasks named, in board order; one that doesn't exist refuses them all. */
  #targets(all: readonly Task[], ids: readonly string[]): Task[] {
    const wanted = new Set(ids);
    const found = all.filter((task) => wanted.has(task.id));
    if (found.length < wanted.size)
      throw new TaskError(
        'A task was deleted meanwhile. Select the tasks again.',
      );
    return found.sort(boardOrder);
  }
}

/** Resolve a batch against one snapshot, including aliases like t-01. */
export function namedTasks(
  all: readonly Task[],
  refs: readonly string[],
): Task[] {
  const lookup = new Map<string, Task>();
  for (const task of all) {
    lookup.set(task.id, task);
    lookup.set(task.key, task);
  }
  const found = new Set<Task>();
  for (const ref of refs) {
    const wanted = ref.trim();
    const key = /^t-\d+$/i.test(wanted)
      ? `T-${Number(wanted.slice(2))}`
      : wanted;
    const task = lookup.get(key);
    if (!task) throw new TaskError(`No task ${wanted}`);
    found.add(task);
  }
  return [...found];
}

/** Shared by the board and MCP. The caller keeps its own undo history. */
export function changeMany(
  tasks: TaskStore,
  targets: readonly Task[],
  apply: (task: Task) => void,
): void {
  tasks.transaction(() => {
    for (const task of targets) {
      try {
        apply(task);
      } catch (error) {
        throw error instanceof RpcError
          ? new TaskError(`${task.key}: ${error.message}`)
          : error;
      }
    }
  });
}

/** Moves `task` to the stage and status `change` names, if it is not there. */
function applyStatus(
  tasks: TaskStore,
  task: Task,
  change: Extract<BulkTaskChange, { field: 'status' }>,
  origin: unknown,
): void {
  // Read again: an earlier change in this call may have moved it.
  const now = tasks.get(task.id);
  // Another project's status is not for this task: it takes the first
  // status of that stage its own project has.
  const own =
    change.statusId !== undefined &&
    now.projectId !== null &&
    tasks.statuses
      .list(now.projectId)
      .some((status) => status.id === change.statusId);
  const statusId = own ? change.statusId : undefined;
  const there =
    now.status === change.status &&
    (statusId === undefined || statusId === now.statusId);
  if (!there)
    tasks.move(
      task.id,
      { status: change.status, statusId, subtasks: 'open' },
      origin,
    );
}

function applyChange(
  tasks: TaskStore,
  task: Task,
  change: BulkTaskChange,
  origin: unknown,
): void {
  switch (change.field) {
    case 'status':
      applyStatus(tasks, task, change, origin);
      return;
    case 'property':
      return applyProperty(tasks, task, change, origin);
    case 'priority':
      tasks.setFields(task.id, { priority: change.priority }, origin);
      return;
    case 'dueDate':
      tasks.setFields(task.id, { dueDate: change.dueDate }, origin);
      return;
    case 'project':
      tasks.setFields(task.id, { projectId: change.projectId }, origin);
      return;
    case 'today':
      // One chosen for that day already keeps its place.
      if (!change.on) tasks.today.leave([task.id], origin, change.day);
      else if (!task.today || task.today.day < change.day)
        tasks.today.plan([task.id], change, origin);
      return;
    case 'label': {
      // Read again: a parent's change may have reached it.
      const labels = tasks.get(task.id).labels;
      const has = labels.includes(change.labelId);
      if (has === change.on) return;
      if (change.on && labels.length >= MAX_TASK_LABELS)
        throw new TaskError(`has ${MAX_TASK_LABELS} labels already.`);
      tasks.setFields(
        task.id,
        {
          labels: change.on
            ? [...labels, change.labelId]
            : labels.filter((id) => id !== change.labelId),
        },
        origin,
      );
      return;
    }
  }
}

function applyProperty(
  tasks: TaskStore,
  task: Task,
  change: Extract<BulkTaskChange, { field: 'property' }>,
  origin: unknown,
): void {
  const fields = change.fields;
  if (
    fields.parentId !== undefined &&
    task.parentId &&
    tasks.get(task.parentId).kind !== 'epic'
  )
    throw new TaskError('Change the parent task’s epic instead.');
  tasks.setFields(
    task.id,
    fields.kind === 'epic' ? { ...fields, parentId: null } : fields,
    origin,
  );
}
