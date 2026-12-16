import {
  isOverdue,
  localDay,
  MilestoneDate,
  MilestoneDescription,
  MilestoneId,
  MilestoneName,
  type Milestone,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ProjectRef } from '../../mcp-projects.ts';
import { actorOf } from '../../origins.ts';
import { TaskRef } from './args.ts';
import type { PlanningTools } from './labels-fields.ts';
import { failure, text } from './text.ts';

const Members = z
  .array(TaskRef)
  .max(50)
  .optional()
  .describe(
    'Tasks to put in it by key or id. They must be in its project. A task is in one milestone, so this moves it from another. Subtasks are not moved with their parent.',
  );
const Create = {
  project: ProjectRef.describe('The project it belongs to: name or id'),
  name: MilestoneName,
  target_date: MilestoneDate.describe('The day it is due, as YYYY-MM-DD'),
  description: MilestoneDescription.optional(),
  tasks: Members,
};
const Edit = {
  id: MilestoneId,
  name: MilestoneName.optional(),
  target_date: MilestoneDate.optional(),
  description: MilestoneDescription.optional(),
  completed: z
    .boolean()
    .optional()
    .describe(
      'True completes the milestone, false opens it again. Its tasks are not changed.',
    ),
  tasks: Members,
  remove_tasks: z
    .array(TaskRef)
    .max(50)
    .optional()
    .describe('Tasks to take out of this milestone; they stay in the project'),
};
type NewMilestone = z.infer<z.ZodObject<typeof Create>>;
type EditMilestone = z.infer<z.ZodObject<typeof Edit>>;

type Held = { keys: string[]; done: number };

/** The tasks in each milestone that count: epics only group other tasks. */
function membersOf(tasks: PlanningTools['tasks']): Map<string, Held> {
  const byMilestone = new Map<string, Held>();
  for (const task of tasks.list()) {
    if (!task.milestoneId || task.kind === 'epic') continue;
    const entry = byMilestone.get(task.milestoneId) ?? { keys: [], done: 0 };
    entry.keys.push(task.key);
    if (task.status === 'done') entry.done += 1;
    byMilestone.set(task.milestoneId, entry);
  }
  return byMilestone;
}

/** A milestone as one line with its state and progress, then its task keys. */
function describe(
  milestone: Milestone,
  held: Held = { keys: [], done: 0 },
  today = localDay(),
): string {
  const state = milestone.completedAt
    ? 'completed'
    : isOverdue(milestone, today)
      ? 'overdue'
      : 'open';
  return `${milestone.name} (due ${milestone.targetDate}, ${state}, ${held.done} of ${held.keys.length} tasks done, id: ${milestone.id})\nTasks: ${held.keys.join(', ') || 'none'}`;
}

function registerList(server: McpServer, tools: PlanningTools): void {
  const { tasks, guard, scope } = tools;
  server.registerTool(
    'list_milestones',
    {
      description:
        'List milestones in date order with their state (open, overdue or completed), how many of their tasks are done, the task keys and ids. Give a project for only its milestones.',
      inputSchema: { project: ProjectRef.optional() },
      annotations: { readOnlyHint: true },
    },
    guard(({ project }: { project?: string | undefined }) => {
      const found = scope(project);
      if (project && !found) return failure(`No project ${project}.`);
      const held = membersOf(tasks);
      const today = localDay();
      return text(
        tasks.milestones
          .list(found?.id)
          .map(
            (milestone) =>
              describe(milestone, held.get(milestone.id), today) +
              (milestone.description ? `\n${milestone.description}` : ''),
          )
          .join('\n') || 'No milestones yet.',
      );
    }),
  );
}

function registerCreate(server: McpServer, tools: PlanningTools): void {
  const { tasks, origin, guard, scope } = tools;
  server.registerTool(
    'create_milestone',
    {
      description:
        'Add a milestone to a project: a name, the day it is due and what it is for. Optionally put tasks of the project in it. Returns its id.',
      inputSchema: Create,
    },
    guard((input: NewMilestone) => {
      const project = scope(input.project);
      if (!project) return failure(`No project ${input.project}.`);
      const members = (input.tasks ?? []).map((ref) => tasks.find(ref));
      return tasks.transaction(() => {
        const milestone = tasks.milestones.create(
          project.id,
          {
            name: input.name,
            targetDate: input.target_date,
            description: input.description ?? '',
          },
          origin,
        );
        for (const task of members)
          tasks.setFields(task.id, { milestoneId: milestone.id }, origin);
        return text(describe(milestone, membersOf(tasks).get(milestone.id)));
      });
    }),
  );
}

/** Why `input` asks for nothing sensible, or undefined. */
function editProblem(
  input: EditMilestone,
  add: readonly { id: string }[],
  remove: readonly { id: string; milestoneId: string | null }[],
): string | undefined {
  if (
    !input.name &&
    !input.target_date &&
    input.description === undefined &&
    input.completed === undefined &&
    !add.length &&
    !remove.length
  )
    return 'Give a new name, day, description, completed or tasks to add or remove.';
  if (add.some((task) => remove.some((other) => other.id === task.id)))
    return 'A task cannot be both added and removed.';
  if (remove.some((task) => task.milestoneId !== input.id))
    return 'Only remove tasks that are in this milestone.';
  return undefined;
}

function registerUpdate(server: McpServer, tools: PlanningTools): void {
  const { tasks, origin, guard } = tools;
  server.registerTool(
    'update_milestone',
    {
      description:
        'Rename a milestone, change its day or description, complete it or open it again, and put tasks in it or take them out. Other tasks stay as they are.',
      inputSchema: Edit,
    },
    guard((input: EditMilestone) => {
      const add = (input.tasks ?? []).map((ref) => tasks.find(ref));
      const remove = (input.remove_tasks ?? []).map((ref) => tasks.find(ref));
      const problem = editProblem(input, add, remove);
      if (problem) return failure(problem);
      return tasks.transaction(() => {
        const milestone = tasks.milestones.update(
          input.id,
          {
            name: input.name,
            targetDate: input.target_date,
            description: input.description,
            completed: input.completed,
          },
          origin,
        );
        for (const task of remove)
          tasks.setFields(task.id, { milestoneId: null }, origin);
        for (const task of add)
          tasks.setFields(task.id, { milestoneId: milestone.id }, origin);
        return text(describe(milestone, membersOf(tasks).get(milestone.id)));
      });
    }),
  );
}

export function registerMilestones(
  server: McpServer,
  tools: PlanningTools,
): void {
  registerList(server, tools);
  registerCreate(server, tools);
  registerUpdate(server, tools);
  const { tasks, origin, guard } = tools;
  if (actorOf(origin).kind === 'agent')
    server.registerTool(
      'delete_milestone',
      {
        description:
          'Permanently delete a milestone by id. Its tasks stay in the project, in no milestone.',
        inputSchema: { id: MilestoneId },
        annotations: { destructiveHint: true },
      },
      guard(({ id }: { id: string }) => {
        const { milestone, taskIds } = tasks.milestones.delete(id, origin);
        return text(
          `Deleted milestone ${milestone.name}; ${taskIds.length} ${taskIds.length === 1 ? 'task' : 'tasks'} left it.`,
        );
      }),
    );
}
