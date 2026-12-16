import {
  isSetByAriadne,
  PropertyValue,
  type RowValues,
  TaskId,
  TaskKind,
  TaskPriority,
  TaskRepeat,
  TaskStatus,
  TaskToday,
  type Task,
} from '@ariadne/contracts';
import { z } from 'zod';
import type { WorkspaceDb } from '../db/index.ts';
import { taskPropertiesOf } from './store/field-values.ts';
import type { TaskFields, TaskStore } from './store.ts';

/** The task fields a change can be taken back on, as stored on a task. */
const TrackedFields = z.object({
  title: z.string(),
  status: TaskStatus,
  /** The project status it was in; null for a built-in one. */
  statusId: z.string().nullable(),
  position: z.number().int(),
  priority: TaskPriority,
  dueDate: z.string().nullable(),
  labels: z.array(z.string()),
  kind: TaskKind,
  parentId: TaskId.nullable(),
  sprintId: z.string().nullable(),
  milestoneId: z.string().nullable(),
  projectId: z.string().nullable(),
  archived: z.literal(true).optional(),
  blockedBy: z.array(TaskId),
  repeat: TaskRepeat.nullable(),
  today: TaskToday.nullable(),
  /**
   * Only the properties a change touched, by property id, null for none:
   * a relation's other side is a task's change of its own.
   */
  fieldValues: z.record(z.string(), PropertyValue.nullable()),
});
export type TrackedFields = z.infer<typeof TrackedFields>;
/** Fields compared whole; `fieldValues` compares property by property. */
const TRACKED = TrackedFields.keyof().options.filter(
  (key) => key !== 'fieldValues',
);

/**
 * One task a change touched: the fields it changed, as they were before and
 * as the change left them, so undo can leave alone what changed since.
 */
export const TaskDiff = z.object({
  id: TaskId,
  /** A reverse Yjs update, encoded for the reply's JSON. */
  description: z.string().optional(),
  before: TrackedFields.partial(),
  after: TrackedFields.partial(),
  /**
   * A moved task's place among the other tasks in its old status, which
   * undo puts it back at: positions shift when a later move spreads tasks
   * out. Older records lack it; their positions were such places.
   */
  index: z.number().int().nonnegative().optional(),
});
export type TaskDiff = z.infer<typeof TaskDiff>;

/** Equal field values; labels and repeats compare by what they hold. */
export const sameValue = (a: unknown, b: unknown): boolean =>
  typeof a === 'object' && typeof b === 'object' && a !== null && b !== null
    ? JSON.stringify(a) === JSON.stringify(b)
    : a === b;

/**
 * Each task whose fields changed between `before` and `after`, with those
 * fields before and after, in the order to put them back: by status and old
 * place, so each lands where it was. Tasks only shift as others move, so
 * only a target, or a task whose status changed, moves back.
 */
export function taskDiffs(
  before: readonly Task[],
  after: readonly Task[],
  targets: ReadonlySet<string>,
): TaskDiff[] {
  const now = new Map(after.map((t) => [t.id, t]));
  const changes: TaskDiff[] = [];
  let places: Map<string, number> | undefined;
  for (const old of before) {
    const task = now.get(old.id);
    if (!task) continue;
    const change: TaskDiff = { id: old.id, before: {}, after: {} };
    for (const key of TRACKED) {
      // A move to another status goes back to its old place in it too.
      const moved = key === 'position' && statusKey(old) !== statusKey(task);
      if (!moved && sameValue(readField(old, key), readField(task, key)))
        continue;
      setField(change.before, key, old);
      setField(change.after, key, task);
    }
    const values = changedValues(old.fieldValues, task.fieldValues);
    if (values) {
      change.before.fieldValues = values.before;
      change.after.fieldValues = values.after;
    }
    if ('position' in change.before)
      change.index = (places ??= placesIn(before)).get(old.id);
    const shiftedOnly =
      !targets.has(old.id) &&
      Object.keys(change.before).length === 1 &&
      'position' in change.before;
    if (Object.keys(change.before).length > 0 && !shiftedOnly)
      changes.push(change);
  }
  const place = (c: TaskDiff) => [
    c.before.status ?? c.after.status ?? '',
    c.index ?? 0,
  ];
  return changes.sort((a, b) => {
    const [sa, pa] = place(a);
    const [sb, pb] = place(b);
    return String(sa).localeCompare(String(sb)) || Number(pa) - Number(pb);
  });
}

type PropertyChanges = Record<string, PropertyValue | null>;

/** The properties whose values differ, before and after (null for none). */
function changedValues(
  before: RowValues,
  after: RowValues,
): { before: PropertyChanges; after: PropertyChanges } | undefined {
  const changed = {
    before: {} as PropertyChanges,
    after: {} as PropertyChanges,
  };
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (sameValue(before[id], after[id])) continue;
    changed.before[id] = before[id] ?? null;
    changed.after[id] = after[id] ?? null;
  }
  return Object.keys(changed.before).length > 0 ? changed : undefined;
}

/**
 * The property values of `before` that still hold what the change set, kept
 * to properties its project still has and Ariadne does not fill in (a
 * property deleted since stays gone). Each property is judged on its own.
 */
function restoredValues(
  db: WorkspaceDb,
  { before, after, now, still }: ValuesRestore,
): Pick<TaskFields, 'fieldValues'> {
  // Back in its old project first, or its values have no home. A subtask
  // that went back with its parent is there already.
  const settled =
    !('projectId' in before) ||
    still('projectId') ||
    now.projectId === before.projectId;
  const project = still('projectId') ? before.projectId : now.projectId;
  if (!before.fieldValues || !settled || !project) return {};
  const allowed = new Set(
    taskPropertiesOf(db, project)
      .filter((p) => !isSetByAriadne(p.type))
      .map((p) => p.id),
  );
  const fieldValues = Object.fromEntries(
    Object.entries(before.fieldValues).filter(
      ([id]) =>
        allowed.has(id) &&
        sameValue(now.fieldValues[id] ?? null, after.fieldValues?.[id] ?? null),
    ),
  );
  return Object.keys(fieldValues).length > 0 ? { fieldValues } : {};
}

/** What `restoredValues` needs to know about one task. */
interface ValuesRestore extends Pick<TaskDiff, 'before' | 'after'> {
  now: Task;
  still: (key: keyof TaskDiff['before']) => boolean;
}

/** Each task's place among the others in its status. */
function placesIn(tasks: readonly Task[]): Map<string, number> {
  const places = new Map<string, number>();
  const keys = new Set(tasks.map(statusKey));
  for (const key of keys)
    tasks
      .filter((t) => statusKey(t) === key)
      .sort((a, b) => a.position - b.position)
      .forEach((t, at) => places.set(t.id, at));
  return places;
}

/** The status a task sits under: its project's, or its stage. */
const statusKey = (task: Pick<Task, 'status' | 'statusId'>): string =>
  task.statusId ?? task.status;

/** A tracked field of a task; a built-in status is `null`, not missing. */
function readField(task: Task, key: keyof TrackedFields): unknown {
  return key === 'statusId' ? (task.statusId ?? null) : task[key];
}

function setField(
  into: TaskDiff['before'],
  key: keyof TrackedFields,
  from: Task,
): void {
  (into as Record<string, unknown>)[key] = readField(from, key);
}

/** The fields of `before` that `still` hold what the change set. */
function restoredFields(
  before: TaskDiff['before'],
  still: (key: keyof TaskDiff['before']) => boolean,
  exists: (id: string) => boolean,
): TaskFields {
  return {
    ...(still('priority') ? { priority: before.priority } : {}),
    ...(still('dueDate') ? { dueDate: before.dueDate } : {}),
    ...(still('repeat') ? { repeat: before.repeat } : {}),
    ...(still('labels') ? { labels: before.labels } : {}),
    ...(still('kind') ? { kind: before.kind } : {}),
    ...(still('parentId') ? { parentId: before.parentId } : {}),
    // A parent brings its project: going back out takes back that too.
    ...(still('projectId') ? { projectId: before.projectId } : {}),
    // A blocker deleted since stays gone.
    ...(still('blockedBy')
      ? { blockedBy: before.blockedBy?.filter(exists) }
      : {}),
  };
}

/**
 * Takes off first every blocking link the change added, on every task whose
 * blockers still are what it set, so putting the old links back cannot meet
 * a loop half undone. Returns those tasks.
 */
function unlinkAdded(
  tasks: TaskStore,
  changes: readonly TaskDiff[],
  origin: unknown,
): Set<string> {
  const relinked = new Set<string>();
  for (const { id, before, after } of changes) {
    if (!before.blockedBy || !after.blockedBy) continue;
    const now = tasks.get(id).blockedBy;
    if (!sameValue(now, after.blockedBy)) continue;
    relinked.add(id);
    const kept = now.filter((blocker) => before.blockedBy?.includes(blocker));
    if (kept.length < now.length)
      tasks.setFields(id, { blockedBy: kept }, origin);
  }
  return relinked;
}

/** Puts back the description and title, which `setFields` does not set. */
function restoreOwn(
  tasks: TaskStore,
  change: TaskDiff,
  now: Task,
  origin: unknown,
): void {
  const { id, before, after, description } = change;
  if (description)
    tasks.applyUpdate(id, Buffer.from(description, 'base64'), origin);
  if (before.title !== undefined && now.title === after.title)
    tasks.rename(id, before.title, origin);
}

/**
 * Puts tasks back in their old projects, parents before their subtasks:
 * a subtask sent back alone while its parent is still elsewhere would leave
 * the parent, and a parent brings its subtasks along. A subtask whose parent
 * is not in that project (it went elsewhere since) stays with its parent.
 */
function restoreProjects(
  tasks: TaskStore,
  changes: readonly TaskDiff[],
  exists: (id: string) => boolean,
  origin: unknown,
): void {
  const depth = (id: string): number => {
    let at = 0;
    for (
      let parent = tasks.get(id).parentId;
      parent && at <= changes.length + 1;
      parent = tasks.get(parent).parentId
    )
      at += 1;
    return at;
  };
  const moved = changes
    .filter(
      ({ id, before, after }) =>
        exists(id) &&
        'projectId' in before &&
        sameValue(tasks.get(id).projectId, after.projectId),
    )
    .map((change) => ({ change, depth: depth(change.id) }))
    .sort((a, b) => a.depth - b.depth);
  for (const { change } of moved) {
    const { id, before, after } = change;
    const now = tasks.get(id);
    // Moved with its parent since, or the parent is elsewhere now.
    if (!sameValue(now.projectId, after.projectId)) continue;
    const parent = now.parentId ? tasks.get(now.parentId) : undefined;
    if (parent && parent.projectId !== before.projectId) continue;
    tasks.setFields(id, { projectId: before.projectId }, origin);
  }
}

/** Puts a task back in its old status and place, if it was moved and not since. */
function restoreMove(
  tasks: TaskStore,
  {
    id,
    before,
    now,
    index,
    statusHolds,
    origin,
  }: {
    id: string;
    before: TaskDiff['before'];
    now: Task;
    index: number | undefined;
    /** The status is still what the change set. */
    statusHolds: boolean;
    origin: unknown;
  },
): void {
  // Moved to another status, or within its own.
  const moved = 'status' in before ? statusHolds : 'position' in before;
  if (!moved) return;
  // A status removed since leaves the stage's default.
  const statusId =
    before.statusId &&
    tasks.statuses
      .list(now.projectId ?? undefined)
      .some((s) => s.id === before.statusId)
      ? before.statusId
      : undefined;
  tasks.move(
    id,
    {
      status: before.status ?? now.status,
      statusId,
      // A status that is gone leaves no per-status place: go to the end.
      index:
        before.statusId && !statusId ? undefined : (index ?? before.position),
    },
    origin,
  );
}

/** What `restoreTasks` takes back. */
export interface TaskRestore {
  /** The tasks changed, in the order to put them back (`taskDiffs`). */
  changes: readonly TaskDiff[];
  /** The copies that finishing repeating tasks made. */
  copies: readonly string[];
  /** Who takes it back; that client is not told. */
  origin: unknown;
}

/**
 * Puts back each field a change made that still holds what the change set,
 * as one transaction (it fails or applies whole), in the order the changes give; a task deleted since stays
 * gone. The copies finished repeating tasks left go first, unless they
 * changed since they were made.
 */
export function restoreTasks(
  { db, tasks }: { db: WorkspaceDb; tasks: TaskStore },
  { changes, copies, origin }: TaskRestore,
): void {
  const ids = new Set(tasks.all().map((t) => t.id));
  const exists = (id: string) => ids.has(id);
  tasks.hold(() =>
    db.transaction(() => {
      for (const id of copies) {
        const copy = exists(id) ? tasks.get(id) : undefined;
        // Renamed, described, moved or done since: it is the user's now.
        if (copy && copy.updatedAt === copy.createdAt) tasks.delete(id, origin);
      }
      const relinked = unlinkAdded(
        tasks,
        changes.filter((c) => exists(c.id)),
        origin,
      );
      restoreProjects(tasks, changes, exists, origin);
      const today: { id: string; today: TaskToday | null }[] = [];
      const sprints = changes.flatMap(({ id, before, after }) =>
        before.sprintId !== undefined && after.sprintId !== undefined
          ? [{ id, before: before.sprintId, after: after.sprintId }]
          : [],
      );
      for (const change of changes) {
        const { id, before, after, index } = change;
        if (!exists(id)) continue;
        const now = tasks.get(id);
        const still = <K extends keyof typeof before>(key: K) =>
          key === 'blockedBy'
            ? relinked.has(id)
            : key in before && sameValue(now[key], after[key]);
        const fields = {
          ...restoredFields(before, still, exists),
          ...(still('milestoneId') && now.projectId === before.projectId
            ? { milestoneId: before.milestoneId }
            : {}),
          ...restoredValues(db, { before, after, now, still }),
        };
        if (Object.keys(fields).length > 0) tasks.setFields(id, fields, origin);
        restoreOwn(tasks, change, now, origin);
        if (still('today') && before.today !== undefined)
          today.push({ id, today: before.today });
        restoreMove(tasks, {
          id,
          before,
          now,
          index,
          statusHolds: still('status'),
          origin,
        });
        // After the move: it goes back to the archive only while done.
        if (change.before.archived && !tasks.get(id).archived)
          tasks.archive.rearchive(id, origin);
      }
      if (sprints.length) tasks.sprints.restoreAssignments(sprints, origin);
      tasks.today.restore(today, origin);
    }),
  );
}
