import {
  descendantsOf,
  placeAt,
  positionBetween,
  type SubtasksOnDone,
  type TaskStatus,
} from '@ariadne/contracts';
import { and, asc, count, desc, eq, inArray, lt, max, ne } from 'drizzle-orm';
import { tasks } from '../../db/schema.ts';
import { column, nodes, requireTask } from './queries.ts';
import { boardOrder, now, type TaskRow, type Tx } from './rows.ts';
import {
  statusKeyOfRow,
  statusesByProject,
  targetOf,
  type StatusesByProject,
  type Target,
} from './status.ts';

/**
 * The tasks a move is numbered among: those in one status. While no project
 * has statuses of its own, a status is its stage, and the database finds
 * its tasks; otherwise rows are told apart by the status they sit under.
 */
interface Scope {
  status: TaskStatus;
  /** The status the tasks sit under, when stages hold several statuses. */
  key: string | undefined;
  byProject: StatusesByProject;
}

/** The tasks in `scope`, in order. */
function scoped(tx: Tx, scope: Scope): TaskRow[] {
  const rows = column(tx, scope.status);
  const { key, byProject } = scope;
  return key === undefined
    ? rows
    : rows.filter((row) => statusKeyOfRow(row, byProject) === key);
}

/** Where `TaskStore.move` sends a task. */
export interface TaskMove {
  status: TaskStatus;
  /**
   * The status of the task's project it goes to (of the stage `status`).
   * Left out, it stays in its status if that fits, else takes the first
   * status of the stage.
   */
  statusId?: string | undefined;
  /**
   * Its place among the other tasks in `status`; past the end means the
   * end. Left out, it goes to the end of a new status, or stays where it is
   * in its own.
   */
  index?: number | undefined;
  /** Moving to Done: `done` also finishes every open task inside it. */
  subtasks?: SubtasksOnDone | undefined;
}

/**
 * Moves task `id`. It takes a position between its new neighbours, so
 * usually no other task changes. Returns every row whose status or position
 * changed.
 */
export function moveTask(tx: Tx, id: string, to: TaskMove): TaskRow[] {
  const task = requireTask(tx, id);
  const byProject = statusesByProject(tx);
  const changed = new Map<string, TaskRow>();
  const target = targetOf(task, to.status, to.statusId, byProject);
  const index =
    to.index ??
    (statusKeyOfRow(task, byProject) === target.key
      ? undefined
      : Number.MAX_SAFE_INTEGER);
  if (index !== undefined)
    place(tx, changed, {
      task,
      target,
      index,
      byProject,
      inStatus: to.statusId !== undefined,
    });
  if (to.status === 'done' && to.subtasks === 'done') {
    const inside = descendantsOf(nodes(tx), id).map((node) => node.id);
    const open = tx
      .select()
      .from(tasks)
      .where(inArray(tasks.id, inside))
      .all()
      .filter((row) => row.status !== 'done')
      .sort(boardOrder);
    for (const row of open) {
      const next = requireTask(tx, row.id);
      place(tx, changed, {
        task: next,
        target: targetOf(next, 'done', undefined, byProject),
        index: Number.MAX_SAFE_INTEGER,
        byProject,
        inStatus: false,
      });
    }
  }
  return [...changed.values()];
}

/**
 * Where a new task goes at the end of `status`. Should the end run out of
 * room, the column is spread out first.
 */
export function endPosition(tx: Tx, status: TaskStatus): number {
  const last = tx
    .select({ value: max(tasks.position) })
    .from(tasks)
    .where(eq(tasks.status, status))
    .get()?.value;
  return (
    positionBetween(last ?? undefined, undefined) ??
    spread(tx, new Map(), {
      scope: { status, key: undefined, byProject: new Map() },
      id: undefined,
      index: Infinity,
    })
  );
}

/** Moves one task, noting every row that changed. */
function place(
  tx: Tx,
  changed: Map<string, TaskRow>,
  {
    task,
    target,
    index,
    byProject,
    inStatus,
  }: {
    task: TaskRow;
    target: Target;
    index: number;
    byProject: StatusesByProject;
    /** `index` counts the tasks of the status, not of the whole stage. */
    inStatus: boolean;
  },
): void {
  const id = task.id;
  const scope: Scope = {
    status: target.status,
    key: inStatus ? target.key : undefined,
    byProject,
  };
  const [before, after] = neighbours(tx, scope, id, index);
  const stays =
    task.status === target.status &&
    statusKeyOfRow(task, byProject) === target.key &&
    (!before || before.position < task.position) &&
    (!after || task.position < after.position);
  if (stays) return;
  const position =
    positionBetween(before?.position, after?.position) ??
    spread(tx, changed, { scope, id, index });
  write(tx, changed, { task, target, position });
}

/**
 * Makes room at `index` among the tasks in `scope` other than `id`, moving
 * as few as `placeAt` needs, and returns the position there.
 */
function spread(
  tx: Tx,
  changed: Map<string, TaskRow>,
  { scope, id, index }: { scope: Scope; id: string | undefined; index: number },
): number {
  const others = scoped(tx, scope).filter((row) => row.id !== id);
  const { position, shifted } = placeAt(others, index);
  for (const row of others) {
    const moved = shifted.get(row.id);
    if (moved === undefined) continue;
    const updatedAt = now();
    tx.update(tasks)
      .set({ position: moved, updatedAt })
      .where(eq(tasks.id, row.id))
      .run();
    changed.set(row.id, { ...row, position: moved, updatedAt });
  }
  return position;
}

/** Gives `task` its new status and position. */
function write(
  tx: Tx,
  changed: Map<string, TaskRow>,
  {
    task,
    target,
    position,
  }: { task: TaskRow; target: Target; position: number },
): void {
  const status = target.status;
  const updatedAt = now();
  // It is done from this moment, unless it already was.
  const doneAt =
    status !== 'done' ? null : task.status === 'done' ? task.doneAt : updatedAt;
  const fields = {
    status,
    statusId: target.statusId,
    position,
    doneAt,
    updatedAt,
    archiveState: status === 'done' ? task.archiveState : ('active' as const),
  };
  tx.update(tasks).set(fields).where(eq(tasks.id, task.id)).run();
  changed.set(task.id, { ...task, ...fields });
}

/**
 * The tasks just before and just after `index` among the tasks in `scope`
 * other than `id`; either is missing at an end of the column.
 */
function neighbours(
  tx: Tx,
  scope: Scope,
  id: string,
  index: number,
): [TaskRow | undefined, TaskRow | undefined] {
  if (scope.key !== undefined) {
    const others = scoped(tx, scope).filter((row) => row.id !== id);
    if (index <= 0) return [undefined, others[0]];
    const before = others[index - 1];
    return before ? [before, others[index]] : [others.at(-1), undefined];
  }
  const others = and(eq(tasks.status, scope.status), ne(tasks.id, id));
  const query = () => tx.select().from(tasks).where(others);
  if (index <= 0) {
    const [first] = query().orderBy(asc(tasks.position)).limit(1).all();
    return [undefined, first];
  }
  const [before, after] = query()
    .orderBy(asc(tasks.position))
    .limit(2)
    .offset(index - 1)
    .all();
  if (before) return [before, after];
  // Past the end.
  const [last] = query().orderBy(desc(tasks.position)).limit(1).all();
  return [last, undefined];
}

/** How many tasks in `status`, other than `id`, sit before `position`. */
function countBelow(
  tx: Tx,
  status: TaskStatus,
  id: string,
  position: number,
): number {
  const row = tx
    .select({ n: count() })
    .from(tasks)
    .where(
      and(
        eq(tasks.status, status),
        ne(tasks.id, id),
        lt(tasks.position, position),
      ),
    )
    .get();
  return row?.n ?? 0;
}

/**
 * How many tasks sit before `row` in its status (not its stage), the index
 * `moveTask` takes to put it back at the same place.
 */
export function indexInStatus(tx: Tx, row: TaskRow): number {
  const byProject = statusesByProject(tx);
  if (byProject.size === 0 || row.statusId === null)
    return countBelow(tx, row.status, row.id, row.position);
  const key = statusKeyOfRow(row, byProject);
  return column(tx, row.status).filter(
    (other) =>
      other.id !== row.id &&
      other.position < row.position &&
      statusKeyOfRow(other, byProject) === key,
  ).length;
}
