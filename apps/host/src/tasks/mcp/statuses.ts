import {
  LabelColor,
  StatusId,
  StatusKind,
  StatusName,
  STATUS_KIND_LABELS,
  stageOf,
  statusesOfProject,
  TaskStatus,
  type ProjectTaskStatus,
  type Task,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ProjectRef } from '../../mcp-projects.ts';
import { actorOf } from '../../origins.ts';
import type { TaskStore } from '../store.ts';
import type { PlanningTools } from './labels-fields.ts';
import { failure, STATUS_LABEL, text } from './text.ts';

/** What a tool's `status` takes: a stage or the name of a project status. */
export const StatusArg = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .describe(
    "todo, doing or done, or the name or id of one of the task's project's statuses (list_statuses names them), such as In review",
  );

/** The statuses that apply to tasks of `projectId`, in board order. */
function statusesFor(
  tasks: TaskStore,
  projectId: string | null,
): ProjectTaskStatus[] {
  return statusesOfProject(tasks.statuses.list(), projectId);
}

/** The status `task` is in. */
function statusOf(
  tasks: TaskStore,
  task: Pick<Task, 'status' | 'statusId' | 'projectId'>,
): ProjectTaskStatus | undefined {
  return statusesFor(tasks, task.projectId).find(
    (status) => status.id === (task.statusId ?? task.status),
  );
}

/** A task's status as the app names it: its project's name, or the stage's. */
export function statusLabel(
  tasks: TaskStore,
  task: Pick<Task, 'status' | 'statusId' | 'projectId'>,
): string {
  return (
    (task.statusId === undefined ? undefined : statusOf(tasks, task)?.name) ??
    STATUS_LABEL[task.status]
  );
}

/** A status asked for by name, as the stage and status a move takes. */
export interface StatusChoice {
  status: TaskStatus;
  statusId?: string | undefined;
  name: string;
}

/**
 * The status `input` names in project `projectId` (a name or id, any case),
 * or a stage word, which fits every project. Refuses a name no status has,
 * listing the ones there are.
 */
export function chooseStatus(
  tasks: TaskStore,
  projectId: string | null,
  input: string,
): StatusChoice | string {
  const wanted = input.trim().toLowerCase();
  const statuses = statusesFor(tasks, projectId);
  const own = statuses.find(
    (status) =>
      status.name.toLowerCase() === wanted ||
      status.id.toLowerCase() === wanted,
  );
  const stage = TaskStatus.safeParse(wanted);
  if (own && own.projectId !== null)
    return {
      status: stageOfKind(own),
      statusId: own.id,
      name: own.name,
    };
  if (stage.success) return { status: stage.data, name: input };
  if (own) return { status: stageOfKind(own), name: own.name };
  return `This project has no status called “${input}”. Its statuses: ${statuses
    .map((status) => status.name)
    .join(', ')}.`;
}

const stageOfKind = (status: ProjectTaskStatus) => stageOf(status.kind);

const Create = {
  project: ProjectRef.describe('The project it belongs to: name or id'),
  name: StatusName,
  kind: StatusKind.describe(
    'The group it belongs to: backlog, unstarted, started, completed or canceled',
  ),
  color: LabelColor.optional(),
};
const Edit = {
  id: StatusId,
  name: StatusName.optional(),
  color: LabelColor.optional(),
  index: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe('Its place among the statuses of its group; 0 is the first'),
};

function line(
  status: ProjectTaskStatus,
  count: number,
  custom: boolean,
): string {
  return `${status.name} (${STATUS_KIND_LABELS[status.kind]}, ${status.color}, ${count} ${count === 1 ? 'task' : 'tasks'}${
    custom ? `, id: ${status.id}` : ', built in'
  })`;
}

export function registerStatuses(
  server: McpServer,
  { tasks, origin, scope, guard }: PlanningTools,
): void {
  server.registerTool(
    'list_statuses',
    {
      description:
        "List a project's task statuses in board order, grouped as Backlog, Unstarted, Started, Completed and Cancelled, with how many tasks are in each. A project that has not set its own has the built-in To do, Doing and Done. Without a project, lists every project that set its own. Set a task's status by name with update_task or create_task.",
      inputSchema: { project: ProjectRef.optional() },
      annotations: { readOnlyHint: true },
    },
    guard(({ project }: { project?: string | undefined }) => {
      const found = scope(project);
      if (project && !found) return failure(`No project ${project}.`);
      const all = tasks.all();
      const count = (id: string, projectId: string | null) =>
        all.filter(
          (task) =>
            task.projectId === projectId &&
            (task.statusId ?? task.status) === id,
        ).length;
      const projectIds = found
        ? [found.id]
        : [...new Set(tasks.statuses.list().flatMap((s) => s.projectId ?? []))];
      if (projectIds.length === 0)
        return text(
          'No project has its own statuses: every task is To do, Doing or Done.',
        );
      return text(
        projectIds
          .map((projectId) => {
            const list = statusesFor(tasks, projectId);
            const own = list.some((status) => status.projectId !== null);
            const lines = list.map((status) =>
              line(status, count(status.id, projectId), own),
            );
            return found
              ? lines.join('\n')
              : `${projectId}:\n${lines.join('\n')}`;
          })
          .join('\n\n'),
      );
    }),
  );

  server.registerTool(
    'create_status',
    {
      description:
        'Add a task status to a project, such as In review (started) or Cancelled (canceled), at the end of its group. The group says what the status means: backlog and unstarted are to do, started is in progress, completed and canceled are done. A project that has the built-in statuses gets its own first.',
      inputSchema: Create,
    },
    guard((input: z.infer<z.ZodObject<typeof Create>>) => {
      const project = scope(input.project);
      if (!project) return failure(`No project ${input.project}.`);
      const status = tasks.statuses.create(
        {
          projectId: project.id,
          name: input.name,
          kind: input.kind,
          color: input.color,
        },
        origin,
      );
      return text(`Added ${line(status, 0, true)}.`);
    }),
  );

  server.registerTool(
    'update_status',
    {
      description:
        'Rename a task status, recolour it or move it within its group. Its tasks keep it. A project that has the built-in statuses gets its own first: ask list_statuses for their ids afterwards.',
      inputSchema: Edit,
    },
    guard((input: z.infer<z.ZodObject<typeof Edit>>) => {
      if (
        input.name === undefined &&
        input.color === undefined &&
        input.index === undefined
      )
        return failure('Give a new name, colour or index.');
      const status = tasks.hold(() => {
        let changed = tasks.statuses.get(input.id);
        if (input.name !== undefined || input.color !== undefined)
          changed = tasks.statuses.update(
            input.id,
            { name: input.name, color: input.color },
            origin,
          );
        if (input.index !== undefined)
          tasks.statuses.move(input.id, input.index, origin);
        return changed;
      });
      return text(`Updated ${status.name}.`);
    }),
  );

  if (actorOf(origin).kind === 'agent')
    server.registerTool(
      'delete_status',
      {
        description:
          'Remove a task status from its project. Its tasks move to `move_to`, another status of the same project, at the end of it. A project keeps at least one Unstarted, one Started and one Completed status.',
        inputSchema: {
          id: StatusId,
          move_to: StatusId.describe('The status its tasks go to: its id'),
        },
        annotations: { destructiveHint: true },
      },
      guard(({ id, move_to }: { id: string; move_to: string }) => {
        const { status, taskIds } = tasks.statuses.remove(id, move_to, origin);
        return text(
          `Removed ${status.name}; ${taskIds.length} ${taskIds.length === 1 ? 'task' : 'tasks'} moved to ${tasks.statuses.get(move_to).name}.`,
        );
      }),
    );
}
