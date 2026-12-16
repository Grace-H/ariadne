import {
  PAGE_CONTENT_FIELD,
  SprintId,
  SubtasksOnDone,
  TaskKind,
  TaskPriority,
  type Task,
} from '@ariadne/contracts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { PlanningTools } from './labels-fields.ts';
import { z } from 'zod';
import { fromMarkdown } from '../../markdown/parse.ts';
import { ProjectRef } from '../../mcp-projects.ts';
import { boardOrder } from '../store/rows.ts';
import { changeMany, namedTasks } from '../bulk.ts';
import { labelNames } from '../label-names.ts';
import type { TaskTools } from '../mcp.ts';
import { TaskError, type TaskStore } from '../store.ts';
import { taskDiffs } from '../task-undo.ts';
import {
  BlockRefsArg,
  Description,
  DueDateArg,
  LabelsArg,
  RepeatArg,
  TaskRef,
  Title,
} from './args.ts';
import { fieldValuesByName, FieldValuesArg } from './fields.ts';
import { chooseStatus, StatusArg, statusLabel } from './statuses.ts';
import {
  blocksText,
  failure,
  fieldsText,
  taskNames,
  text,
  type ToolResult,
} from './text.ts';

/** Most tasks one `update_tasks` call may change. */
const MAX_BULK = 100;
/** More tasks than this, or any description replaced on several, asks the user first. */
const CONFIRM_ABOVE = 25;
/** The most description state one bulk call may hold, so its Undo stays small. */
const MAX_UNDO_BYTES = 1_000_000;

const Shared = {
  project: ProjectRef.nullable()
    .optional()
    .describe('Project name or id, or null to leave the project'),
  sprint: SprintId.nullable()
    .optional()
    .describe('Open sprint id from list_sprints, or null for the backlog'),
  description: Description.optional().describe(
    'Replace the description with Markdown. An empty string clears it.',
  ),
  append_description: Description.optional().describe(
    'Append Markdown as new blocks instead of replacing the description.',
  ),
  unarchive: z
    .literal(true)
    .optional()
    .describe('Restore an archived task to Done'),
  status: StatusArg.optional(),
  index: z.number().int().nonnegative().optional(),
  subtasks: SubtasksOnDone.optional().describe(
    'When moving to done: done also finishes every open task inside it; open (the default) leaves them',
  ),
  kind: TaskKind.optional(),
  parent: TaskRef.nullable()
    .optional()
    .describe('The epic or task it goes inside, or null to take it out'),
  priority: TaskPriority.optional(),
  due_date: DueDateArg,
  labels: LabelsArg,
  fields: FieldValuesArg,
  repeat: RepeatArg.nullable()
    .optional()
    .describe('How it repeats once done, or null to stop it repeating'),
  blocked_by: BlockRefsArg.describe(
    'The tasks that block this one (keys or ids); replaces them all. [] removes them all.',
  ),
  blocks: BlockRefsArg.describe(
    'The tasks this one blocks (keys or ids); replaces them all. [] removes them all.',
  ),
};

/** One new title for a hundred tasks is a mistake, so only `update_task` renames. */
const Changes = { title: Title.optional(), ...Shared };
const UpdateInput = { task: TaskRef, ...Changes };
const BulkInput = {
  tasks: z.array(TaskRef).min(1).max(MAX_BULK),
  ...Shared,
};
type TaskUpdate = z.infer<z.ZodObject<typeof UpdateInput>>;
type BulkUpdate = z.infer<z.ZodObject<typeof BulkInput>>;
type Changes = z.infer<z.ZodObject<typeof Changes>>;

export function registerUpdates(
  server: McpServer,
  tools: TaskTools,
  guard: PlanningTools['guard'],
): void {
  server.registerTool(
    'update_task',
    {
      title: 'Update task',
      description:
        'Edit a task’s Markdown description, project or sprint, rename it, move it to another status (todo, doing, done), for example to mark it done, or set its priority, due date, labels, custom fields, repeat, kind (task or epic), parent, or blocking links: `blocked_by` lists the tasks that must be done before it, `blocks` the tasks waiting on it. A task cannot block itself or a task that blocks it. A moved task goes to the end of its new status unless `index` says where (0 is the top). Moving a task with open subtasks to done leaves them open unless `subtasks` is done.',
      inputSchema: UpdateInput,
    },
    guard((args: TaskUpdate) => updateTask(tools, args)),
  );

  const run = guard((args: BulkUpdate) => updateTasks(tools, args));
  server.registerTool(
    'update_tasks',
    {
      title: 'Update tasks',
      description: `Apply the same update_task changes (not a new title) to 1–${MAX_BULK} tasks together. Give tasks as keys or ids. All changes succeed or none do, and the answer says what each task has now. Ariadne asks the user in the app first when more than ${CONFIRM_ABOVE} tasks change, or when a description is replaced on several. Under an Assistant reply, one Undo takes them all back; other clients have no undo.`,
      inputSchema: BulkInput,
    },
    async (args, extra) =>
      (await confirmBulk(tools, args, extra.signal)) ?? run(args),
  );
}

/** Asks the user about a large or sweeping bulk change; a refusal when they don't allow it. */
async function confirmBulk(
  { ask, asker }: TaskTools,
  { tasks: refs, ...args }: BulkUpdate,
  signal: AbortSignal,
): Promise<ToolResult | undefined> {
  const sweeping = args.description !== undefined && refs.length > 1;
  if (refs.length <= CONFIRM_ABOVE && !sweeping) return undefined;
  const names = refs.slice(0, 3).join(', ');
  const more = refs.length > 3 ? ` and ${refs.length - 3} more` : '';
  const what = Object.entries(args)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key.replaceAll('_', ' '))
    .join(', ');
  const answer = await ask?.(
    {
      title: `Change ${refs.length} tasks?`,
      detail: `Change ${what || 'them'} for ${names}${more}.`,
      action: 'Change',
      asker: asker ?? 'An agent',
    },
    signal,
  );
  if (answer === 'allowed') return undefined;
  return failure(
    answer === 'declined'
      ? 'The user said no in Ariadne. Nothing changed. Do not ask again unless the user asks.'
      : 'The user did not answer in Ariadne in time, or the app is not open. Nothing changed. Tell the user what you wanted to change and ask them to try again.',
  );
}

function validate(args: Changes) {
  if (Object.values(args).every((value) => value === undefined))
    throw new TaskError(
      `Give at least one change: ${Object.keys(Changes).join(', ')}.`,
    );
  if (args.description !== undefined && args.append_description !== undefined)
    throw new TaskError('Give either description or append_description.');
}

function updateTasks(
  tools: TaskTools,
  { tasks: refs, ...args }: BulkUpdate,
): ToolResult {
  validate(args);
  const { tasks } = tools;
  const before = tasks.all();
  const targets = namedTasks(before, refs).sort(boardOrder);
  if (args.index !== undefined) targets.reverse();
  // Move ancestors first so a subtask keeps its parent across projects.
  if (args.project !== undefined) {
    const all = new Map(before.map((task) => [task.id, task]));
    const depth = (task: Task): number => {
      const parent = task.parentId && all.get(task.parentId);
      return parent ? 1 + depth(parent) : 0;
    };
    targets.sort((a, b) => depth(a) - depth(b));
  }
  keepUndoSmall(tasks, targets, args);
  const described = new Set<string>();
  changeMany(tasks, targets, (task) => {
    const done = changeOne(tools, task, args, false);
    if (done.includes(DESCRIBED)) described.add(task.id);
  });
  return text(holdingText(tools, before, targets, described));
}

/** The tasks as the store holds them now, and which stayed as they were. */
function holdingText(
  tools: TaskTools,
  before: readonly Task[],
  targets: readonly Task[],
  described: ReadonlySet<string>,
): string {
  const { tasks, scope } = tools;
  const after = new Map(tasks.all().map((task) => [task.id, task]));
  const ids = new Set(targets.map((task) => task.id));
  const changed = new Set(
    taskDiffs(before, [...after.values()], ids).map((d) => d.id),
  );
  const names = taskNames(tasks, targets);
  const sprints = new Map(tasks.sprints.list().map((s) => [s.id, s.name]));
  const lines = targets.map((target) => {
    const task = after.get(target.id) ?? target;
    if (!changed.has(task.id) && !described.has(task.id))
      return `${task.key} is unchanged.`;
    const project = task.projectId && scope(task.projectId)?.name;
    const sprint = task.sprintId && sprints.get(task.sprintId);
    const now = [
      statusLabel(tasks, task),
      fieldsText(task, names),
      project && `project: ${project}`,
      sprint && `sprint: ${sprint}`,
      described.has(task.id) && 'description updated',
    ].filter(Boolean);
    return `${task.key} now: ${now.join(', ')}.`;
  });
  const count = lines.filter((line) => !line.endsWith('is unchanged.')).length;
  return `Changed ${count} of ${targets.length} tasks.\n${lines.join('\n')}`;
}

/** Refuses descriptions so large that one Undo could not hold them all. */
function keepUndoSmall(
  tasks: TaskStore,
  targets: readonly Task[],
  args: Changes,
): void {
  if (args.description === undefined && args.append_description === undefined)
    return;
  const bytes = targets.reduce(
    (sum, t) => sum + tasks.load(t.id).byteLength,
    0,
  );
  if (bytes > MAX_UNDO_BYTES)
    throw new TaskError(
      `These ${targets.length} descriptions hold ${Math.round(bytes / 1000)} KB, more than one Undo can keep (${MAX_UNDO_BYTES / 1000} KB). Change fewer tasks at once.`,
    );
}

/** What `describeTask` says when it wrote the description. */
const DESCRIBED = 'updated its description';

/**
 * Every change `args` asks for on one task, as what it did. `say` is false in
 * a bulk call, which reads the answer from the store once at the end.
 */
function changeOne(
  tools: TaskTools,
  before: Task,
  args: Changes,
  say = true,
): string[] {
  const { tasks, origin } = tools;
  // Read again: an earlier change in this call may have moved it.
  const task = tasks.get(before.id);
  return [
    ...(say ? setFields(tools, task, args) : writeFields(tools, task, args)),
    ...rename(tasks, task, args.title, origin),
    ...describeTask(tools, task, args),
    ...move(tasks, task, args, origin),
    ...(args.unarchive && tasks.archive.restore(task.id, origin)
      ? ['restored from archive']
      : []),
  ];
}

function describeTask(
  { tasks, files, origin }: TaskTools,
  task: Task,
  args: Changes,
): string[] {
  const markdown = args.description ?? args.append_description;
  if (markdown === undefined || args.append_description === '') return [];
  const blocks = markdown
    ? fromMarkdown(markdown, { labels: labelNames(tasks), files })
    : [];
  const done: string[] = [];
  tasks.writeDescription(
    task.id,
    (doc) => {
      const body = doc.getXmlFragment(PAGE_CONTENT_FIELD);
      if (!blocks.length && (args.description === undefined || !body.length))
        return;
      done.push(DESCRIBED);
      if (args.description !== undefined && body.length) {
        body.delete(0, body.length);
      }
      if (blocks.length) {
        body.insert(body.length, blocks);
      }
    },
    origin,
  );
  return done;
}

function updateTask(
  tools: TaskTools,
  { task: ref, ...args }: TaskUpdate,
): ToolResult {
  validate(args);
  const { tasks } = tools;
  const task = tasks.find(ref);
  // Refuse a status the project lacks before anything else changes.
  if (args.status !== undefined && args.parent === undefined) {
    const problem = chooseStatus(tasks, task.projectId, args.status);
    if (typeof problem === 'string') return failure(problem);
  }
  const done = tasks.transaction(() => changeOne(tools, task, args));
  if (done.length === 0) return text(`${task.key} is unchanged.`);
  return text(`${task.key} ${done.join(' and ')}.`);
}

function taskFields(
  { tasks, scope, origin }: TaskTools,
  task: Task,
  args: Changes,
) {
  const parent = args.parent ? tasks.find(args.parent) : undefined;
  const projectId = args.project === null ? null : scope(args.project)?.id;
  if (parent && projectId !== undefined && parent.projectId !== projectId)
    throw new TaskError(`${parent.key} is not in that project.`);
  const destination = parent ? parent.projectId : projectId;
  const ids = (refs: string[] | undefined) =>
    refs?.map((ref) => tasks.find(ref).id);
  const fields = {
    // Before labels, so a wrong field name makes no labels.
    fieldValues:
      args.fields &&
      fieldValuesByName(
        tasks,
        destination === undefined ? task : { ...task, projectId: destination },
        args.fields,
      ),
    priority: args.priority,
    dueDate: args.due_date,
    labels: args.labels && tasks.labelIds(args.labels, origin),
    kind: args.kind,
    parentId: args.parent === null ? null : parent?.id,
    projectId,
    sprintId: args.sprint,
    blockedBy: ids(args.blocked_by),
    blocks: ids(args.blocks),
    repeat: args.repeat,
  };
  return Object.values(fields).some((value) => value !== undefined)
    ? fields
    : undefined;
}

/** Sets the fields without describing them, for a bulk call. */
function writeFields(tools: TaskTools, task: Task, args: Changes): string[] {
  const fields = taskFields(tools, task, args);
  if (fields) tools.tasks.setFields(task.id, fields, tools.origin);
  return [];
}

function setFields(tools: TaskTools, task: Task, args: Changes): string[] {
  const { tasks, origin } = tools;
  const fields = taskFields(tools, task, args);
  if (!fields) return [];
  const before = fieldsText(task, taskNames(tasks, [task]));
  const linksBefore = blocksText(task, tasks.all());
  const updated = tasks.setFields(task.id, fields, origin);
  const after = fieldsText(updated, taskNames(tasks, [updated]));
  const linksAfter = blocksText(updated, tasks.all());
  const done = placementText(tools, task, updated);
  if (after !== before) {
    done.push(
      after
        ? `now has ${after}`
        : 'has no priority, due date, labels, repeat or custom fields',
    );
  }
  if (linksAfter !== linksBefore) {
    done.push(linksAfter || 'has no blocking links');
  }
  if (updated.kind !== task.kind) {
    done.push(`is now ${updated.kind === 'epic' ? 'an epic' : 'a task'}`);
  }
  if (updated.parentId !== task.parentId) {
    const all = tasks.all();
    const key = (id: string | null) =>
      all.find((t) => t.id === id)?.key ?? 'its parent';
    done.push(
      updated.parentId
        ? `is now inside ${key(updated.parentId)}`
        : `was taken out of ${key(task.parentId)}`,
    );
  }
  return done;
}

function placementText(tools: TaskTools, task: Task, updated: Task): string[] {
  const done: string[] = [];
  if (updated.projectId !== task.projectId)
    done.push(
      updated.projectId
        ? `joined project ${tools.scope(updated.projectId)?.name}`
        : 'left its project',
    );
  if (updated.sprintId !== task.sprintId)
    done.push(
      updated.sprintId
        ? `joined sprint ${tools.tasks.sprints.list().find((s) => s.id === updated.sprintId)?.name}`
        : 'returned to the backlog',
    );
  return done;
}

function rename(
  tasks: TaskStore,
  task: Task,
  title: string | undefined,
  origin: unknown,
): string[] {
  if (title === undefined || title === task.title) return [];
  tasks.rename(task.id, title, origin);
  return [`renamed to “${title}”`];
}

type Chosen = Exclude<ReturnType<typeof chooseStatus>, string>;

function move(
  tasks: TaskStore,
  before: Task,
  { status, index, subtasks }: Changes,
  origin: unknown,
): string[] {
  // Read again: this call may have moved it to another project.
  const task = tasks.get(before.id);
  const chosen =
    status === undefined
      ? undefined
      : chooseStatus(tasks, task.projectId, status);
  if (typeof chosen === 'string') throw new TaskError(chosen);
  const target = chosen?.status ?? task.status;
  const open = openToFinish(tasks, task, target, subtasks);
  const finishing = subtasks === 'done' && open.length > 0;
  const stays = inStatus(task, chosen) && index === undefined;
  if (stays && !finishing) return [];
  const known = new Set(tasks.all().map((t) => t.id));
  const moved = tasks.move(
    task.id,
    { status: target, statusId: chosen?.statusId, index, subtasks },
    origin,
  );
  if (moved.length === 0) return [];
  const keys = open.map((t) => t.key).join(', ');
  const done = stays
    ? // Already done: only what was open inside it moved.
      [`finished ${keys} inside it`]
    : [movedText(tasks, task, { index, along: finishing ? keys : '' })];
  if (subtasks !== 'done' && open.length > 0) {
    done.push(
      `still has open tasks inside: ${keys} (pass subtasks: done to finish them too)`,
    );
  }
  return [...done, ...copiesText(moved, known)];
}

/** Open tasks inside one that is about to be finished. */
function openToFinish(
  tasks: TaskStore,
  task: Task,
  target: Task['status'],
  subtasks: TaskUpdate['subtasks'],
): Task[] {
  return target === 'done' && (task.status !== 'done' || subtasks === 'done')
    ? tasks.openInside(task.id)
    : [];
}

/** Whether `task` is in the status `chosen` names (any when none is). */
function inStatus(task: Task, chosen: Chosen | undefined): boolean {
  return (
    chosen === undefined ||
    (chosen.statusId ?? chosen.status) === (task.statusId ?? task.status) ||
    (chosen.statusId === undefined && chosen.status === task.status)
  );
}

/** `moved to Doing, position 2 with T-4`. */
function movedText(
  tasks: TaskStore,
  task: Task,
  { index, along }: { index: number | undefined; along: string },
): string {
  const position =
    index === undefined ? '' : `, position ${tasks.indexOf(task.id) + 1}`;
  const state = statusLabel(tasks, tasks.get(task.id));
  return `moved to ${state}${position}${along ? ` with ${along}` : ''}`;
}

/** The copies repeating tasks left, such as `left its next copy T-9 due 2026-12-17`. */
function copiesText(moved: readonly Task[], known: ReadonlySet<string>) {
  return moved
    .filter((t) => !known.has(t.id))
    .map(
      (t) =>
        `left its next copy ${t.key}${t.dueDate ? ` due ${t.dueDate}` : ''}`,
    );
}
