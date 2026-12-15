import { z } from 'zod';
import { LabelColor } from './colors.ts';
import { ProjectId } from './projects.ts';
import { Task, TaskId, type TaskStatus } from './tasks.ts';

/**
 * The kinds of status a project's tasks can be in, in the order the board
 * shows them. A kind says what a status means for the work: the board, Today
 * and the due-date rules read it, whatever the status is called.
 */
export const STATUS_KINDS = [
  'backlog',
  'unstarted',
  'started',
  'completed',
  'canceled',
] as const;
export const StatusKind = z.enum(STATUS_KINDS);
export type StatusKind = z.infer<typeof StatusKind>;

/** A kind as the app names it (Settings groups statuses under these). */
export const STATUS_KIND_LABELS: Record<StatusKind, string> = {
  backlog: 'Backlog',
  unstarted: 'Unstarted',
  started: 'Started',
  completed: 'Completed',
  canceled: 'Cancelled',
};

/**
 * Where a task with a status of `kind` stands: Backlog and Unstarted are to
 * do, Started is doing, and Completed and Cancelled are done (closed).
 */
export function stageOf(kind: StatusKind): TaskStatus {
  if (kind === 'started') return 'doing';
  return kind === 'completed' || kind === 'canceled' ? 'done' : 'todo';
}

/** The kinds that must keep one status each, so every stage has a home. */
export const REQUIRED_KINDS: readonly StatusKind[] = [
  'unstarted',
  'started',
  'completed',
];

/** Most statuses one project can have. */
export const MAX_PROJECT_STATUSES = 30;

export const StatusId = z.string().min(1).max(64);

/** A status's name: one line, no surrounding spaces. */
export const StatusName = z
  .string()
  .transform((name) => name.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1, 'Give the status a name.').max(40));

/**
 * One status of a project. A project that has not set its own has the
 * built-in three (`DEFAULT_STATUSES`), whose ids are the stage names.
 */
export const ProjectTaskStatus = z.object({
  id: StatusId,
  /** The project it belongs to; null for the built-in statuses. */
  projectId: ProjectId.nullable(),
  name: StatusName,
  color: LabelColor,
  kind: StatusKind,
});
export type ProjectTaskStatus = z.infer<typeof ProjectTaskStatus>;

/** What a project has until it sets its own: To do, Doing and Done. */
export const DEFAULT_STATUSES: readonly ProjectTaskStatus[] = [
  {
    id: 'todo',
    projectId: null,
    name: 'To do',
    color: 'gray',
    kind: 'unstarted',
  },
  {
    id: 'doing',
    projectId: null,
    name: 'Doing',
    color: 'yellow',
    kind: 'started',
  },
  {
    id: 'done',
    projectId: null,
    name: 'Done',
    color: 'purple',
    kind: 'completed',
  },
];

const KIND_RANK = new Map(STATUS_KINDS.map((kind, at) => [kind, at]));

/** Statuses as the board shows them: by kind, then the order set. */
export function inStatusOrder<T extends Pick<ProjectTaskStatus, 'kind'>>(
  statuses: readonly T[],
): T[] {
  // `sort` is stable, so statuses of one kind keep the order they came in.
  return [...statuses].sort(
    (a, b) => (KIND_RANK.get(a.kind) ?? 0) - (KIND_RANK.get(b.kind) ?? 0),
  );
}

/**
 * The statuses of project `projectId`, in board order: the ones it set (from
 * `stored`, in their set order), or the built-in three.
 */
export function statusesOfProject(
  stored: readonly ProjectTaskStatus[],
  projectId: string | null | undefined,
): ProjectTaskStatus[] {
  const own =
    projectId === null || projectId === undefined
      ? []
      : stored.filter((status) => status.projectId === projectId);
  return own.length > 0 ? inStatusOrder(own) : [...DEFAULT_STATUSES];
}

/** The status id a task shows under: its own, or its stage's built-in. */
export const statusKeyOf = (task: Pick<Task, 'status' | 'statusId'>): string =>
  task.statusId ?? task.status;

/** The status a task new to `stage` takes in `statuses`: the first that fits. */
export function defaultStatusFor(
  statuses: readonly ProjectTaskStatus[],
  stage: TaskStatus,
): ProjectTaskStatus | undefined {
  const inStage = statuses.filter((status) => stageOf(status.kind) === stage);
  return (
    inStage.find((status) => status.kind !== 'backlog') ??
    inStage[0] ??
    undefined
  );
}

/**
 * Why `change` to a project's `statuses` is refused, or undefined when it
 * is fine. A project keeps one Unstarted, one Started and one Completed
 * status at least, and a limited number overall.
 */
export function statusesProblem(
  statuses: readonly Pick<ProjectTaskStatus, 'kind'>[],
): string | undefined {
  if (statuses.length > MAX_PROJECT_STATUSES)
    return `A project can have ${MAX_PROJECT_STATUSES} statuses at most.`;
  for (const kind of REQUIRED_KINDS) {
    if (!statuses.some((status) => status.kind === kind))
      return `A project needs at least one ${STATUS_KIND_LABELS[kind]} status.`;
  }
  return undefined;
}

export const TaskStatusMethods = {
  /** Every status projects set for themselves, per project in board order. */
  'taskStatuses.list': {
    params: z.object({ projectId: ProjectId.optional() }).nullish(),
    result: z.array(ProjectTaskStatus),
  },
  /**
   * Gives project `projectId` statuses of its own, starting from the
   * built-in three, so they can be changed; does nothing if it has them.
   * Returns its statuses.
   */
  'taskStatuses.customize': {
    params: z.object({ projectId: ProjectId }),
    result: z.array(ProjectTaskStatus),
  },
  /** Adds a status of `kind` at the end of its group. */
  'taskStatuses.create': {
    params: z.object({
      projectId: ProjectId,
      name: StatusName,
      kind: StatusKind,
      color: LabelColor.optional(),
    }),
    result: ProjectTaskStatus,
  },
  /** Renames or recolours a status. */
  'taskStatuses.update': {
    params: z.object({
      id: StatusId,
      name: StatusName.optional(),
      color: LabelColor.optional(),
    }),
    result: ProjectTaskStatus,
  },
  /**
   * Puts a status at `index` among those of its kind (a status stays in its
   * group). Returns the project's statuses.
   */
  'taskStatuses.move': {
    params: z.object({ id: StatusId, index: z.number().int().nonnegative() }),
    result: z.array(ProjectTaskStatus),
  },
  /**
   * Removes a status; its tasks go to `moveTo`, another status of the same
   * project, at the end of it. Returns the removed status and every task
   * that changed, so `taskStatuses.restore` can take it back.
   */
  'taskStatuses.remove': {
    params: z.object({ id: StatusId, moveTo: StatusId }),
    result: z.object({
      status: ProjectTaskStatus,
      /** Where it stood among its kind. */
      index: z.number().int().nonnegative(),
      /** The tasks it held, which moved. */
      taskIds: z.array(TaskId),
    }),
  },
  /**
   * Brings back a status removed just now, at `index` among its kind, with
   * the tasks it held (`taskIds`) that are still in its project. Returns the
   * status.
   */
  'taskStatuses.restore': {
    params: z.object({
      status: ProjectTaskStatus,
      index: z.number().int().nonnegative(),
      taskIds: z.array(TaskId).max(100_000),
    }),
    result: ProjectTaskStatus,
  },
};
