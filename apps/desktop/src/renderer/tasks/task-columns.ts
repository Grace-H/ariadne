import { cachedContent } from './task-cache.ts';
import {
  DEFAULT_STATUSES,
  byTargetDate,
  TASK_PRIORITIES,
  stageOf,
  epicOf,
  placementProblem,
  type DatabaseRow,
  type Milestone,
  type ProjectTaskStatus,
  type Property,
  type PropertyChoice,
  type PropertyValue,
  type RowValues,
  type Sprint,
  type Task,
  type TaskLabel,
  type WorkedOutTask,
  currentSprint,
  matchesDue,
  taskFilter,
  type DatabaseFilter,
  type DatabaseSort,
} from '@ariadne/contracts';
import { queryRows } from '@ariadne/database';
import { PRIORITY_LABELS } from './task-fields.ts';
import { isFiltered } from './view-filters.ts';
import { outsideArchived } from '../archived-projects.ts';
import { columnKeyOf, moveTo, statusesFor } from '../task-statuses/statuses.ts';
import { boardOrder } from './task-moves.ts';
import type { TaskFieldChange, TasksContext } from './tasks-context.ts';

/*
 * A project's tasks as rows of the shared database table (#1172): what a
 * task holds of its own (its key, status, priority, due day, labels, type,
 * epic, sprint, milestone, progress, and when it was made and changed) reads as
 * properties built into tasks, beside the task properties its project
 * added. The table draws, sorts and totals them all alike; a value set on a
 * built-in one goes to the task as the list and board set it.
 */

/** The columns built into tasks, by id. Saved views name them this way. */
export const TASK_COLUMNS = [
  'key',
  'status',
  'priority',
  'due',
  'labels',
  'type',
  'epic',
  'sprint',
  'milestone',
  'progress',
  'created',
  'updated',
] as const;
export type TaskColumn = (typeof TASK_COLUMNS)[number];

/** Built-in columns hidden until shown. */
export const HIDDEN_BY_DEFAULT: readonly TaskColumn[] = [
  'sprint',
  'milestone',
  'created',
  'updated',
];

/** Built-in columns nobody types into: Ariadne works them out. */
const READ_ONLY: ReadonlySet<string> = new Set<TaskColumn>([
  'key',
  'progress',
  'created',
  'updated',
]);

export const isTaskColumn = (id: string): id is TaskColumn =>
  (TASK_COLUMNS as readonly string[]).includes(id);

/** Whether column `id` is built into tasks and set only by Ariadne. */
export const isReadOnly = (id: string): boolean => READ_ONLY.has(id);

/** What the built-in columns offer, from what the tasks view knows. */
interface ColumnSources {
  /** The project shown, which the properties belong to; '' for all tasks. */
  databaseId: string;
  labels: readonly TaskLabel[];
  sprints: readonly Sprint[];
  /** The milestones of the project shown (every project's for all tasks). */
  milestones: readonly Milestone[];
  /** The epics a task can go into. */
  epics: readonly Task[];
  /** The statuses a task can be in: the project shown's, else the built-in. */
  statuses: readonly ProjectTaskStatus[];
}

const PRIORITY_COLORS = {
  low: 'gray',
  medium: 'yellow',
  high: 'orange',
  urgent: 'red',
} as const;

/** The sprints as options: open ones first, closed ones marked. */
function sprintChoices(sprints: readonly Sprint[]): PropertyChoice[] {
  const open = sprints.filter((s) => s.closedAt === null);
  const closed = sprints.filter((s) => s.closedAt !== null);
  return [
    ...open.map((s) => ({ id: s.id, name: s.name, color: 'blue' as const })),
    ...closed.map((s) => ({ id: s.id, name: `${s.name} (closed)` })),
  ];
}

/** The columns built into tasks, as properties the table can show. */
function taskColumns(sources: ColumnSources): Property[] {
  const { databaseId } = sources;
  const property = (
    id: TaskColumn,
    name: string,
    type: Property['type'],
    options: Property['options'] = {},
  ): Property => ({ id, databaseId, name, type, options });
  return [
    property('key', 'Key', 'text'),
    property('status', 'Status', 'status', {
      choices: sources.statuses.map((status) => ({
        id: status.id,
        name: status.name,
        group: stageOf(status.kind),
        color: status.color,
      })),
    }),
    property('priority', 'Priority', 'select', {
      choices: TASK_PRIORITIES.filter((p) => p !== 'none').map((p) => ({
        id: p,
        name: PRIORITY_LABELS[p],
        color: PRIORITY_COLORS[p],
      })),
    }),
    property('due', 'Due', 'date'),
    property('labels', 'Labels', 'multiSelect', {
      choices: sources.labels.map(({ id, name, color }) => ({
        id,
        name,
        color,
      })),
    }),
    property('type', 'Type', 'select', {
      choices: [
        { id: 'task', name: 'Task' },
        { id: 'epic', name: 'Epic', color: 'purple' },
      ],
    }),
    property('epic', 'Epic', 'select', {
      choices: sources.epics.map((epic) => ({
        id: epic.id,
        name: epic.title || 'Untitled',
        color: 'purple',
      })),
    }),
    property('sprint', 'Sprint', 'select', {
      choices: sprintChoices(sources.sprints),
    }),
    property('milestone', 'Milestone', 'select', {
      choices: byTargetDate(sources.milestones).map((milestone) => ({
        id: milestone.id,
        name: milestone.name,
        color: milestone.completedAt ? 'green' : 'blue',
      })),
    }),
    property('progress', 'Progress', 'number', {
      numberFormat: 'progress',
    }),
    property('created', 'Created', 'createdTime'),
    property('updated', 'Updated', 'editedTime'),
  ];
}

/** Done and all tasks right inside each task, by id. */
function tally(tasks: readonly Task[]) {
  const counts = new Map<string, { done: number; total: number }>();
  for (const task of tasks) {
    if (!task.parentId) continue;
    const count = counts.get(task.parentId) ?? { done: 0, total: 0 };
    count.total += 1;
    if (task.status === 'done') count.done += 1;
    counts.set(task.parentId, count);
  }
  return counts;
}

/** `task`'s own values, by built-in column, empty ones left out. */
function ownValues(
  task: Task,
  epic: string | undefined,
  count: { done: number; total: number } | undefined,
  statuses: readonly ProjectTaskStatus[],
): RowValues {
  const values: RowValues = {
    key: task.key,
    status: columnKeyOf(task, statuses),
    type: task.kind,
  };
  if (task.priority !== 'none') values.priority = task.priority;
  if (task.dueDate) values.due = { start: task.dueDate };
  if (task.labels.length > 0) values.labels = [...task.labels];
  if (epic) values.epic = epic;
  if (task.sprintId) values.sprint = task.sprintId;
  if (task.milestoneId) values.milestone = task.milestoneId;
  if (count && count.total > 0) {
    values.progress = Math.round((count.done / count.total) * 100);
  }
  return values;
}

interface TaskRowIndex {
  byId: ReadonlyMap<string, Task>;
  counts: ReturnType<typeof tally>;
  statuses: readonly ProjectTaskStatus[];
}

/** The virtual grid needs every id, but only reads values for drawn
 * rows unless a sort or calculation needs the whole column. Keep each
 * result for the lifetime of this draw, including later scrolls.
 * `values` is a getter on the prototype: spreading a TaskRow drops it, so
 * copy a row with an explicit `values` (as `withPending` does). */
class TaskRow implements DatabaseRow {
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly filled: Task['filled'];
  readonly createdBy = 'user';
  readonly editedBy = 'user';
  #task: Task;
  #index: TaskRowIndex;
  #values?: RowValues;

  constructor(task: Task, index: TaskRowIndex) {
    this.#task = task;
    this.filled = task.filled;
    this.#index = index;
    this.id = task.id;
    this.title = task.title;
    this.createdAt = task.createdAt;
    this.updatedAt = task.updatedAt;
  }

  get values(): RowValues {
    const { byId, counts, statuses } = this.#index;
    return (this.#values ??= {
      ...this.#task.fieldValues,
      ...ownValues(
        this.#task,
        epicOf(byId, this.#task)?.id,
        counts.get(this.id),
        statuses,
      ),
    });
  }
}

/** A task change to store `value` in built-in column `id`. */
export type ColumnChange =
  | {
      kind: 'fields';
      fields: TaskFieldChange;
      /** What the cell shows until the host answers, if not the value. */
      shown?: PropertyValue | null;
      /** What was left out of the value, to say so. */
      note?: string;
    }
  | { kind: 'status'; status: Task['status']; statusId?: string }
  /** Can't be set this way, and why. */
  | { kind: 'refused'; why: string };

/** A due day: one day, so a range's end and a time are left out. */
function dueChange(value: PropertyValue | null): ColumnChange {
  const date =
    value && typeof value === 'object' && !Array.isArray(value)
      ? value
      : undefined;
  const day = date ? date.start.slice(0, 10) : null;
  const trimmed = !!date && (!!date.end || date.start.length > 10);
  return {
    kind: 'fields',
    fields: { dueDate: day },
    shown: day ? { start: day } : null,
    ...(trimmed
      ? { note: 'A due date is one day: only its first day was kept.' }
      : {}),
  };
}

/**
 * `task` as a `kind` under `parentId` (its parent when left out), or why
 * the hierarchy refuses it: an epic stays at the top, and an epic in
 * another project can't take it.
 */
function placed(
  task: Task,
  tasks: readonly Task[],
  kind: Task['kind'],
  parentId: string | null = kind === 'epic' ? null : task.parentId,
): ColumnChange {
  const parent = tasks.find((t) => t.id === parentId);
  const why =
    parent && parent.projectId !== task.projectId
      ? `${parent.key} is in another project.`
      : placementProblem(tasks, task.id, { kind, parentId });
  if (why) return { kind: 'refused', why };
  return {
    kind: 'fields',
    fields: {
      ...(kind === task.kind ? {} : { kind }),
      ...(parentId === task.parentId ? {} : { parentId }),
    },
  };
}

const asText = (value: PropertyValue | null): string | null =>
  typeof value === 'string' ? value : null;

/** What choosing status `value` among `statuses` does to a task. */
export function statusChange(
  value: PropertyValue | null,
  statuses: readonly ProjectTaskStatus[],
): ColumnChange {
  const status = statuses.find((s) => s.id === value);
  if (!status) return { kind: 'refused', why: 'A task always has a status.' };
  return { kind: 'status', ...moveTo(status) };
}

/** What storing `value` (null to take it off) in column `id` of `task` does. */
export function columnChange(
  id: TaskColumn,
  value: PropertyValue | null,
  task: Task,
  tasks: readonly Task[],
): ColumnChange {
  switch (id) {
    case 'status':
      return statusChange(value, DEFAULT_STATUSES);
    case 'priority': {
      const priority = TASK_PRIORITIES.find((p) => p === value) ?? 'none';
      return { kind: 'fields', fields: { priority } };
    }
    case 'due':
      return dueChange(value);
    case 'labels':
      return {
        kind: 'fields',
        fields: { labels: Array.isArray(value) ? [...value] : [] },
      };
    case 'type':
      return placed(task, tasks, value === 'epic' ? 'epic' : 'task');
    case 'epic':
      return placed(task, tasks, task.kind, asText(value));
    case 'sprint':
      return { kind: 'fields', fields: { sprintId: asText(value) } };
    case 'milestone':
      return { kind: 'fields', fields: { milestoneId: asText(value) } };
    default:
      return { kind: 'refused', why: 'Ariadne sets this one itself.' };
  }
}

/** What the table shows of `context`: its columns and its rows, in order. */
export interface TableContent {
  byId: ReadonlyMap<string, Task>;
  /** Every column it can show: built-in ones, then task properties. */
  properties: Property[];
  /** The tasks shown, as rows, sorted as the table's settings say. */
  rows: DatabaseRow[];
}

/** Values on their way to the host, by task and then column; null takes one off. */
export type PendingValues = ReadonlyMap<
  string,
  ReadonlyMap<string, PropertyValue | null>
>;

/** `row` with `pending` laid over its values. */
function withPending(row: DatabaseRow, pending: PendingValues): DatabaseRow {
  const mine = pending.get(row.id);
  if (!mine || mine.size === 0) return row;
  const values = { ...row.values };
  for (const [id, value] of mine) {
    if (value === null) delete values[id];
    else values[id] = value;
  }
  return { ...row, values };
}

/** `row` with what the host worked out laid over its values and authors. */
export function withWorkedOut(
  row: DatabaseRow,
  worked: ReadonlyMap<string, WorkedOutTask> | undefined,
): DatabaseRow {
  const found = worked?.get(row.id);
  if (!found) return row;
  return {
    ...row,
    values: { ...row.values, ...found.values },
    createdBy: found.createdBy,
    editedBy: found.editedBy,
  };
}

/**
 * Every column the table can show for `context`: the built-in ones, then
 * the task properties of the project shown (every project's for all tasks).
 */
export function tableProperties(context: TasksContext): Property[] {
  return [
    ...taskColumns({
      databaseId: context.project ?? '',
      labels: context.labels,
      sprints: context.sprints,
      milestones: context.milestones.filter(
        (m) => context.project === undefined || m.projectId === context.project,
      ),
      epics: scoped(context).filter((task) => task.kind === 'epic'),
      statuses: boardStatuses(context),
    }),
    ...context.properties.filter(
      (p) => context.project === undefined || p.databaseId === context.project,
    ),
  ];
}

/**
 * The table's columns and rows for `context`: the tasks the filters let
 * through, in board order (status, then place) unless the table sorts
 * them, with what the host worked out and values still on their way laid
 * over.
 */
export function tableContent(
  context: TasksContext,
  pending: PendingValues = new Map(),
  worked: ReadonlyMap<string, WorkedOutTask> = context.worked ?? new Map(),
): TableContent {
  const properties = tableProperties(context);
  const shown = scoped(context).sort(boardOrder);
  const { byId, rowOf } = taskRows(
    context.tasks,
    boardStatuses(context),
    worked,
  );
  const rows = shown.map((task) => withPending(rowOf(task), pending));
  const filter = context.filters.filter ?? taskFilter(context.filters);
  const sorts = context.table.sorts;
  const search = context.filters.search;
  const matched = queryTasks(
    { properties, rows },
    {
      filter,
      sorts,
      search,
      today: context.today(),
      current: currentSprint(context.sprints)?.id,
    },
    byId,
    context.pinned,
  );
  return {
    byId,
    properties,
    rows: matched,
  };
}

/**
 * The tasks of the project shown, or of every project in use. `tasks` keeps
 * all of them, since moves are numbered among every task in a status, as
 * the host numbers them.
 */
export function scoped(context: TasksContext): Task[] {
  const active = context.tasks.filter((task) => !task.archived);
  return context.project === undefined
    ? [...outsideArchived(active, context.archivedProjects())]
    : active.filter((task) => task.projectId === context.project);
}

/**
 * The statuses the board and list show: those of the project shown, or the
 * built-in three when every project's tasks are shown together.
 */
export function boardStatuses(context: TasksContext): ProjectTaskStatus[] {
  return statusesFor(context.statuses, context.project);
}

export function ordered(context: TasksContext) {
  return context.table.sorts.length > 0;
}

export function visible(context: TasksContext): Task[] {
  if (!ordered(context) && !isFiltered(context.filters)) return scoped(context);
  // A grouped board reads the same result for every lane, and key presses ask
  // again and again: keep the last result for as long as its inputs stand.
  const { rows, byId } = context.drawing
    ? (context.drawing.result ??= tableContent(context))
    : cachedContent(context, tableContent);
  return rows.map((row) => byId.get(row.id)!);
}

const relative = {
  currentSprint: 'Current sprint',
  week: 'Due this week',
  later: 'Due later',
  overdue: 'Overdue',
} as const;
export function queryProperties(properties: Property[]): Property[] {
  return [
    ...properties,
    ...Object.entries(relative).map(([id, name]): Property => ({
      id,
      name,
      databaseId: '',
      type: 'checkbox',
      options: {},
    })),
  ];
}

interface TaskQuery {
  filter: DatabaseFilter;
  sorts: DatabaseSort[];
  search: string | undefined;
  today: string;
  current: string | undefined;
}

/** Query-only values keep relative filters live. An epic belongs to its
 * own lane for filtering, but its parent cell must remain empty. */
function queryTasks(
  source: { properties: Property[]; rows: DatabaseRow[] },
  query: TaskQuery,
  byId: ReadonlyMap<string, Task>,
  pinned: ReadonlySet<string>,
) {
  const { filter, sorts, search, today, current } = query;
  if (!filter.items.length && !search?.trim() && !sorts.length)
    return source.rows;

  const ids = new Set(
    [
      ...filter.items.flatMap((item) =>
        'conditions' in item ? item.conditions : [item],
      ),
      ...sorts,
    ].map((c) => c.property),
  );
  const extra = Object.keys(relative).some((key) => ids.has(key));
  const original = new Map<string, DatabaseRow>();
  const rows = source.rows.map((row) => {
    const task = byId.get(row.id)!;
    if (!extra && (task.kind !== 'epic' || !ids.has('epic'))) return row;
    original.set(row.id, row);
    const values = { ...row.values };
    if (task.kind === 'epic') values.epic = task.id;
    if (extra) {
      values.currentSprint = task.sprintId === current;
      for (const when of ['week', 'later', 'overdue'] as const)
        values[when] = matchesDue(task, when, today);
    }
    return { ...row, values };
  });
  return queryRows(
    {
      properties: extra
        ? queryProperties(source.properties)
        : source.properties,
      rows,
    },
    { filter, sorts, search },
    { now: today, keep: pinned },
  ).map((row) => original.get(row.id) ?? row);
}

/** The same lazy task values and authors for the grid and card groups. */
export function taskRows(
  tasks: readonly Task[],
  statuses: readonly ProjectTaskStatus[],
  worked: ReadonlyMap<string, WorkedOutTask> = new Map(),
) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const index = { byId, counts: tally(tasks), statuses };
  return {
    byId,
    rowOf: (task: Task) => withWorkedOut(new TaskRow(task, index), worked),
  };
}
