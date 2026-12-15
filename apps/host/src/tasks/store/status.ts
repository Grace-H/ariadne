import {
  defaultStatusFor,
  inStatusOrder,
  stageOf,
  type ProjectTaskStatus,
  type TaskStatus,
} from '@ariadne/contracts';
import { asc, eq } from 'drizzle-orm';
import { taskStatuses } from '../../db/schema.ts';
import { TaskError, type TaskRow, type Tx } from './rows.ts';

export type StatusRow = typeof taskStatuses.$inferSelect;

export const toStatus = ({
  id,
  projectId,
  name,
  color,
  kind,
}: StatusRow): ProjectTaskStatus => ({
  id,
  projectId,
  name,
  color: color as ProjectTaskStatus['color'],
  kind,
});

export function requireStatus(tx: Tx, id: string): StatusRow {
  const row = tx
    .select()
    .from(taskStatuses)
    .where(eq(taskStatuses.id, id))
    .get();
  if (!row) throw new TaskError('Status not found');
  return row;
}

/** The statuses projects set, each project's in board order. */
export type StatusesByProject = ReadonlyMap<
  string,
  readonly ProjectTaskStatus[]
>;

/** Every status any project set, grouped by project in board order. */
export function statusesByProject(tx: Tx): StatusesByProject {
  const rows = tx
    .select()
    .from(taskStatuses)
    .orderBy(asc(taskStatuses.position), asc(taskStatuses.createdAt))
    .all();
  const grouped = new Map<string, ProjectTaskStatus[]>();
  for (const row of rows) {
    const list = grouped.get(row.projectId);
    if (list) list.push(toStatus(row));
    else grouped.set(row.projectId, [toStatus(row)]);
  }
  return new Map(
    [...grouped].map(([projectId, list]) => [projectId, inStatusOrder(list)]),
  );
}

/**
 * The status id a task shows under, as `Task.statusId` has it: its stored
 * status while that is a status of its project and of its stage, else its
 * project's first status of that stage. Undefined while its project has no
 * statuses of its own (the built-in one named by the stage is meant).
 */
export function statusIdOfRow(
  row: Pick<TaskRow, 'status' | 'statusId' | 'projectId'>,
  byProject: StatusesByProject,
): string | undefined {
  const own = row.projectId === null ? undefined : byProject.get(row.projectId);
  if (!own) return undefined;
  const stored = own.find((status) => status.id === row.statusId);
  if (stored && stageOf(stored.kind) === row.status) return stored.id;
  return defaultStatusFor(own, row.status)?.id;
}

/** The key a row sits under in a column: its status id, or its stage. */
export const statusKeyOfRow = (
  row: Pick<TaskRow, 'status' | 'statusId' | 'projectId'>,
  byProject: StatusesByProject,
): string => statusIdOfRow(row, byProject) ?? row.status;

/** Where a task goes: its stage, the status row it stores, and its key. */
export interface Target {
  status: TaskStatus;
  /** What `tasks.status_id` holds: null for a built-in status. */
  statusId: string | null;
  /** The status it sits under; its stage for a built-in one. */
  key: string;
}

/**
 * Where `row` goes when moved to `stage`, in the status `statusId` of its
 * project if one is named (it must be of that stage). Without one, it stays
 * in its status if that is of the stage, else takes the project's first
 * status of it.
 */
export function targetOf(
  row: Pick<TaskRow, 'status' | 'statusId' | 'projectId'>,
  stage: TaskStatus,
  statusId: string | undefined,
  byProject: StatusesByProject,
): Target {
  const own = row.projectId === null ? undefined : byProject.get(row.projectId);
  if (statusId !== undefined) {
    if (!own)
      return statusId === stage
        ? { status: stage, statusId: null, key: stage }
        : failing('That status belongs to another project.');
    const wanted = own.find((status) => status.id === statusId);
    if (!wanted) return failing('That status belongs to another project.');
    if (stageOf(wanted.kind) !== stage)
      return failing(`${wanted.name} is not a ${stage} status.`);
    return { status: stage, statusId: wanted.id, key: wanted.id };
  }
  if (!own) return { status: stage, statusId: null, key: stage };
  const current = statusIdOfRow(row, byProject);
  const chosen =
    row.status === stage && current !== undefined
      ? current
      : defaultStatusFor(own, stage)?.id;
  return {
    status: stage,
    statusId: chosen ?? null,
    key: chosen ?? stage,
  };
}

function failing(message: string): never {
  throw new TaskError(message);
}

/**
 * Where a new task of project `projectId` goes: the stage of the status
 * `statusId` names, else `stage`, in that status or the project's first of
 * the stage.
 */
export function newTaskTarget(
  projectId: string | null,
  stage: TaskStatus,
  statusId: string | undefined,
  byProject: StatusesByProject,
): Target {
  const named = byProject
    .get(projectId ?? '')
    ?.find((candidate) => candidate.id === statusId);
  const wanted = named ? stageOf(named.kind) : stage;
  return targetOf(
    { projectId, status: wanted, statusId: null },
    wanted,
    statusId,
    byProject,
  );
}
