import {
  DEFAULT_STATUSES,
  MAX_PROJECT_STATUSES,
  STATUS_KINDS,
  TASK_STATUSES,
  stageOf,
  statusesProblem,
  type LabelColor,
  type ProjectTaskStatus,
  type StatusKind,
} from '@ariadne/contracts';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { WorkspaceDb } from '../db/index.ts';
import { taskStatuses, tasks } from '../db/schema.ts';
import { moveTask } from './store/move.ts';
import { requireProject } from './store/queries.ts';
import { now, TaskError, type Tx } from './store/rows.ts';
import {
  requireStatus,
  statusesByProject,
  statusKeyOfRow,
  toStatus,
  type StatusRow,
} from './store/status.ts';
import type { TaskStore } from './store.ts';

/** The colour a new status of each kind starts with. */
const KIND_COLORS: Record<StatusKind, LabelColor> = {
  backlog: 'gray',
  unstarted: 'gray',
  started: 'yellow',
  completed: 'purple',
  canceled: 'red',
};

/** What a removed status was: where it stood and the tasks it held. */
export interface RemovedStatus {
  status: ProjectTaskStatus;
  index: number;
  taskIds: string[];
}

/** The statuses of `projectId` as rows, in board order. */
function rowsOf(tx: Tx, projectId: string): StatusRow[] {
  const rows = tx
    .select()
    .from(taskStatuses)
    .where(eq(taskStatuses.projectId, projectId))
    .orderBy(asc(taskStatuses.position), asc(taskStatuses.createdAt))
    .all();
  return STATUS_KINDS.flatMap((kind) =>
    rows.filter((row) => row.kind === kind),
  );
}

/** Refuses a name another status of the project has, ignoring case. */
function checkName(rows: readonly StatusRow[], name: string, id?: string) {
  const taken = rows.find(
    (row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase(),
  );
  if (taken) throw new TaskError(`This project has a status called ${name}.`);
}

/**
 * The statuses projects set for their tasks. A project with none has the
 * built-in To do, Doing and Done, until a first change gives it its own.
 * Changes reach clients as task changes, through `changed`.
 */
export class StatusStore {
  #db: WorkspaceDb;
  #changed: (origin: unknown) => void;
  #tasks: TaskStore;

  constructor(
    db: WorkspaceDb,
    changed: (origin: unknown) => void,
    tasks: TaskStore,
  ) {
    this.#db = db;
    this.#changed = changed;
    this.#tasks = tasks;
  }

  /** The statuses projects set, a project's in board order. */
  list(projectId?: string): ProjectTaskStatus[] {
    const byProject = statusesByProject(this.#db);
    if (projectId !== undefined) return [...(byProject.get(projectId) ?? [])];
    return [...byProject.values()].flat();
  }

  get(id: string): ProjectTaskStatus {
    return toStatus(requireStatus(this.#db, id));
  }

  /** Gives project `projectId` statuses of its own, if it has none yet. */
  customize(projectId: string, origin?: unknown): ProjectTaskStatus[] {
    const made = this.#db.transaction((tx) => {
      requireProject(tx, projectId);
      return seed(tx, projectId);
    });
    if (made) this.#changed(origin);
    return this.list(projectId);
  }

  create(
    fields: {
      projectId: string;
      name: string;
      kind: StatusKind;
      color?: LabelColor | undefined;
    },
    origin?: unknown,
  ): ProjectTaskStatus {
    const status = this.#db.transaction((tx) => {
      requireProject(tx, fields.projectId);
      seed(tx, fields.projectId);
      const rows = rowsOf(tx, fields.projectId);
      checkName(rows, fields.name);
      const problem = statusesProblem([...rows, { kind: fields.kind }]);
      if (problem) throw new TaskError(problem);
      const sameKind = rows.filter((row) => row.kind === fields.kind);
      const row: StatusRow = {
        id: randomUUID(),
        projectId: fields.projectId,
        name: fields.name,
        color: fields.color ?? KIND_COLORS[fields.kind],
        kind: fields.kind,
        position: Math.max(-1, ...sameKind.map((r) => r.position)) + 1,
        createdAt: now(),
      };
      tx.insert(taskStatuses).values(row).run();
      return toStatus(row);
    });
    this.#changed(origin);
    return status;
  }

  update(
    id: string,
    fields: { name?: string | undefined; color?: LabelColor | undefined },
    origin?: unknown,
  ): ProjectTaskStatus {
    const status = this.#db.transaction((tx) => {
      const row = requireStatus(tx, id);
      if (fields.name !== undefined)
        checkName(rowsOf(tx, row.projectId), fields.name, id);
      const set = {
        ...(fields.name !== undefined && { name: fields.name }),
        ...(fields.color !== undefined && { color: fields.color }),
      };
      if (Object.keys(set).length > 0)
        tx.update(taskStatuses).set(set).where(eq(taskStatuses.id, id)).run();
      return toStatus({ ...row, ...set });
    });
    this.#changed(origin);
    return status;
  }

  /** Puts status `id` at `index` among those of its kind. */
  move(id: string, index: number, origin?: unknown): ProjectTaskStatus[] {
    const row = this.#db.transaction((tx) => {
      const found = requireStatus(tx, id);
      const group = rowsOf(tx, found.projectId).filter(
        (other) => other.kind === found.kind,
      );
      const without = group.filter((other) => other.id !== id);
      without.splice(Math.min(index, without.length), 0, found);
      without.forEach((other, at) => {
        if (other.position !== at)
          tx.update(taskStatuses)
            .set({ position: at })
            .where(eq(taskStatuses.id, other.id))
            .run();
      });
      return found;
    });
    this.#changed(origin);
    return this.list(row.projectId);
  }

  /**
   * Removes status `id`; its tasks go to the end of `moveTo`, another status
   * of the project. A project keeps an Unstarted, a Started and a Completed
   * status.
   */
  remove(id: string, moveTo: string, origin?: unknown): RemovedStatus {
    return this.#tasks.hold(() => {
      const removed = this.#db.transaction((tx) => {
        const row = requireStatus(tx, id);
        const target = requireStatus(tx, moveTo);
        if (target.projectId !== row.projectId || target.id === id)
          throw new TaskError('Pick another status of the same project.');
        const rows = rowsOf(tx, row.projectId);
        const problem = statusesProblem(rows.filter((r) => r.id !== id));
        if (problem) throw new TaskError(problem);
        const byProject = statusesByProject(tx);
        const held = tx
          .select()
          .from(tasks)
          .where(eq(tasks.projectId, row.projectId))
          .all()
          .filter((task) => statusKeyOfRow(task, byProject) === id)
          .sort((a, b) => a.position - b.position);
        // A plain move: no repeating copies or sprint changes come of it.
        for (const task of held)
          moveTask(tx, task.id, {
            status: stageOf(target.kind),
            statusId: target.id,
          });
        const index = rows
          .filter((r) => r.kind === row.kind)
          .findIndex((r) => r.id === id);
        tx.delete(taskStatuses).where(eq(taskStatuses.id, id)).run();
        return {
          status: toStatus(row),
          index,
          taskIds: held.map((task) => task.id),
        };
      });
      this.#changed(origin);
      return removed;
    });
  }

  /**
   * Brings back a status removed just now at `index` among its kind, with
   * the tasks it held that are still in its project.
   */
  restore(removed: RemovedStatus, origin?: unknown): ProjectTaskStatus {
    const { status, index, taskIds } = removed;
    return this.#tasks.hold(() => {
      this.#db.transaction((tx) => {
        requireProject(tx, status.projectId);
        // A built-in status is told by its stage name: never a stored id.
        if ((TASK_STATUSES as readonly string[]).includes(status.id))
          throw new TaskError('That is not a removed status.');
        const rows = rowsOf(tx, status.projectId!);
        if (rows.some((row) => row.id === status.id))
          throw new TaskError('That status is back already.');
        checkName(rows, status.name);
        if (rows.length >= MAX_PROJECT_STATUSES)
          throw new TaskError(
            `A project can have ${MAX_PROJECT_STATUSES} statuses at most.`,
          );
        tx.insert(taskStatuses)
          .values({
            id: status.id,
            projectId: status.projectId!,
            name: status.name,
            color: status.color,
            kind: status.kind,
            position: 0,
            createdAt: now(),
          })
          .run();
        const group = rowsOf(tx, status.projectId!).filter(
          (row) => row.kind === status.kind && row.id !== status.id,
        );
        const at = Math.min(index, group.length);
        [...group.slice(0, at), { id: status.id }, ...group.slice(at)].forEach(
          (row, position) =>
            tx
              .update(taskStatuses)
              .set({ position })
              .where(eq(taskStatuses.id, row.id))
              .run(),
        );
        const back = tx
          .select({ id: tasks.id })
          .from(tasks)
          .where(
            and(
              eq(tasks.projectId, status.projectId!),
              inArray(tasks.id, taskIds),
            ),
          )
          .all();
        for (const { id } of back)
          moveTask(tx, id, {
            status: stageOf(status.kind),
            statusId: status.id,
          });
      });
      this.#changed(origin);
      return this.get(status.id);
    });
  }
}

/** Gives a project the built-in statuses as its own; true if it had none. */
function seed(tx: Tx, projectId: string): boolean {
  const had = tx
    .select({ id: taskStatuses.id })
    .from(taskStatuses)
    .where(eq(taskStatuses.projectId, projectId))
    .limit(1)
    .get();
  if (had) return false;
  tx.insert(taskStatuses)
    .values(
      DEFAULT_STATUSES.map((status) => ({
        id: randomUUID(),
        projectId,
        name: status.name,
        color: status.color,
        kind: status.kind,
        position: 0,
        createdAt: now(),
      })),
    )
    .run();
  return true;
}
