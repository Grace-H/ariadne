import {
  SubtasksOnDone,
  TaskKind,
  TaskPriority,
  type Task,
} from '@ariadne/contracts';
import { z } from 'zod';
import { TaskError, type TaskStore } from '../store.ts';
import {
  BlockRefsArg,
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

/** What `update_task` takes. */
export const UpdateInput = {
  task: TaskRef,
  unarchive: z
    .literal(true)
    .optional()
    .describe('Restore an archived task to Done'),
  title: Title.optional(),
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

/** What `update_task` was asked to change. */
export type TaskUpdate = z.infer<z.ZodObject<typeof UpdateInput>>;

/**
 * Applies an agent's update as separate store changes (fields, title, place),
 * told to the app and noted in the task's activity as one, as `origin`, and
 * says what changed.
 */
export function updateTask(
  tasks: TaskStore,
  args: TaskUpdate,
  origin: unknown,
): ToolResult {
  const { task: ref, ...changes } = args;
  if (Object.values(changes).every((value) => value === undefined)) {
    return failure(
      'Give a new title, status, index, priority, due date, labels, fields, repeat, kind, parent, blocked_by or blocks.',
    );
  }
  const task = tasks.find(ref);
  // Refuse a status the project lacks before anything else changes.
  if (args.status !== undefined && args.parent === undefined) {
    const problem = chooseStatus(tasks, task.projectId, args.status);
    if (typeof problem === 'string') return failure(problem);
  }
  const done = tasks.hold(() => [
    ...setFields(tasks, task, args, origin),
    ...rename(tasks, task, args.title, origin),
    ...move(tasks, task, args, origin),
    ...(args.unarchive && tasks.archive.restore(task.id, origin)
      ? ['restored from archive']
      : []),
  ]);
  if (done.length === 0) return text(`${task.key} is unchanged.`);
  return text(`${task.key} ${done.join(' and ')}.`);
}

function setFields(
  tasks: TaskStore,
  task: Task,
  args: TaskUpdate,
  origin: unknown,
): string[] {
  const { parent } = args;
  const parentId =
    parent === undefined || parent === null ? parent : tasks.find(parent).id;
  const ids = (refs: string[] | undefined) =>
    refs?.map((ref) => tasks.find(ref).id);
  const fields = {
    // Before labels, so a wrong field name makes no labels.
    fieldValues: args.fields && fieldValuesByName(tasks, task, args.fields),
    priority: args.priority,
    dueDate: args.due_date,
    labels: args.labels && tasks.labelIds(args.labels, origin),
    kind: args.kind,
    parentId,
    blockedBy: ids(args.blocked_by),
    blocks: ids(args.blocks),
    repeat: args.repeat,
  };
  if (Object.values(fields).every((value) => value === undefined)) return [];
  const before = fieldsText(task, taskNames(tasks, [task]));
  const linksBefore = blocksText(task, tasks.all());
  const updated = tasks.setFields(task.id, fields, origin);
  const after = fieldsText(updated, taskNames(tasks, [updated]));
  const linksAfter = blocksText(updated, tasks.all());
  const done: string[] = [];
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
  { status, index, subtasks }: TaskUpdate,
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
