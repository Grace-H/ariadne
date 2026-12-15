import {
  DEFAULT_STATUSES,
  defaultStatusFor,
  stageOf,
  statusKeyOf,
  statusesOfProject,
  type ProjectTaskStatus,
  type StatusKind,
  type Task,
  type TaskStatus,
} from '@ariadne/contracts';
import type { IconName } from '../icons.ts';

/*
 * What the views know of a project's own statuses (#1035): which statuses a
 * task can be in, which one it is in, and where it shows. A project that set
 * none has the built-in To do, Doing and Done, whose ids are the stage
 * names, so a task shows under `statusId ?? status` either way.
 */

/** Each kind of status's icon. */
export const KIND_ICONS: Record<StatusKind, IconName> = {
  backlog: 'statusBacklog',
  unstarted: 'statusTodo',
  started: 'statusDoing',
  completed: 'statusDone',
  canceled: 'statusCancelled',
};

/** The statuses tasks of project `projectId` can be in, in board order. */
export function statusesFor(
  stored: readonly ProjectTaskStatus[],
  projectId: string | null | undefined,
): ProjectTaskStatus[] {
  return statusesOfProject(stored, projectId);
}

/**
 * The key of the column `task` shows in among `statuses`: its own status
 * when they list it, else the first of its stage (the built-in one, when
 * several projects' tasks share a view of the built-in statuses).
 */
export function columnKeyOf(
  task: Pick<Task, 'status' | 'statusId'>,
  statuses: readonly ProjectTaskStatus[],
): string {
  const own = statusKeyOf(task);
  if (statuses.some((status) => status.id === own)) return own;
  return defaultStatusFor(statuses, task.status)?.id ?? task.status;
}

/** The status `task` is in, among the statuses of its project. */
export function statusOfTask(
  task: Pick<Task, 'status' | 'statusId'>,
  statuses: readonly ProjectTaskStatus[],
): ProjectTaskStatus {
  const key = columnKeyOf(task, statuses);
  return (
    statuses.find((status) => status.id === key) ??
    DEFAULT_STATUSES.find((status) => status.id === task.status) ??
    DEFAULT_STATUSES[0]!
  );
}

/** Where a move to `status` of the stage lands: the status the task takes. */
export function targetStatusId(
  task: Pick<Task, 'status' | 'statusId' | 'projectId'>,
  stage: TaskStatus,
  statusId: string | undefined,
  stored: readonly ProjectTaskStatus[],
): string | undefined {
  if (statusId !== undefined) return statusId;
  const own = statusesFor(stored, task.projectId);
  const stays = task.status === stage;
  if (stays) return task.statusId;
  const first = defaultStatusFor(own, stage);
  return first && first.projectId !== null ? first.id : undefined;
}

/** A status of a project, or one of the built-in three by its stage. */
export type StatusLike = ProjectTaskStatus | TaskStatus;

/** `status` as a status: a stage word is the built-in one. */
export function asStatus(status: StatusLike): ProjectTaskStatus {
  if (typeof status !== 'string') return status;
  return DEFAULT_STATUSES.find((s) => s.id === status) ?? DEFAULT_STATUSES[0]!;
}

/**
 * Where a move to `status` goes: its stage, and its id when it is one a
 * project set (the built-in ones are told by their stage).
 */
export function moveTo(status: ProjectTaskStatus): {
  status: TaskStatus;
  statusId?: string;
} {
  return {
    status: stageOf(status.kind),
    ...(status.projectId !== null && { statusId: status.id }),
  };
}

/** The tasks in `status`, in position order: the stage's for a built-in one. */
export function tasksInStatus(
  tasks: readonly Task[],
  status: ProjectTaskStatus,
): Task[] {
  const own = status.projectId !== null;
  return tasks
    .filter((task) =>
      own ? task.statusId === status.id : task.status === status.id,
    )
    .sort((a, b) => a.position - b.position);
}
