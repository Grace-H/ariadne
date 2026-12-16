import {
  epicOf,
  type LabelColor,
  type CustomField,
  type Task,
  type TaskLabel,
  type TaskPriority,
} from '@ariadne/contracts';
import {
  fieldName,
  isFieldKey,
  type FieldKey,
} from '../custom-fields/field-filters.ts';
import { el } from '../dom.ts';

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  none: 'No priority',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

/**
 * How tasks are ordered within a group. `manual` is the dragged order;
 * `newest` (Created) and `updated` put the latest first.
 */
export const TASK_SORTS = [
  'manual',
  'priority',
  'due',
  'newest',
  'updated',
  'title',
] as const;
type BuiltInSort = (typeof TASK_SORTS)[number];
/** A built-in order, or a custom field's (`field:<id>`). */
export type TaskSort = BuiltInSort | FieldKey;

const isFieldSort = (sort: TaskSort): sort is FieldKey =>
  sort.startsWith('field:');

const SORT_LABELS: Record<BuiltInSort, string> = {
  manual: 'Manual order',
  priority: 'Priority',
  due: 'Due date',
  newest: 'Created',
  updated: 'Updated',
  title: 'Title',
};

/** What `sort` orders by, as the sort menu names it. */
export function sortLabel(
  sort: TaskSort,
  fields: readonly CustomField[],
): string {
  return isFieldSort(sort) ? fieldName(sort, fields) : SORT_LABELS[sort];
}

export const COLOR_LABELS: Record<LabelColor, string> = {
  gray: 'Gray',
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
};

/**
 * What the list can group by: a field of every task, a project property
 * (`field:<id>`), or nothing (one plain list).
 */
export const LIST_GROUPINGS = [
  'status',
  'priority',
  'project',
  'label',
  'epic',
  'sprint',
  'milestone',
  'type',
  'key',
  'progress',
  'created',
  'updated',
  'due',
  'none',
] as const;
type BuiltInGrouping = (typeof LIST_GROUPINGS)[number];
export type ListGrouping = BuiltInGrouping | FieldKey;
export const GROUPING_LABELS: Record<BuiltInGrouping, string> = {
  status: 'Status',
  priority: 'Priority',
  project: 'Project',
  label: 'Label',
  epic: 'Epic',
  sprint: 'Sprint',
  milestone: 'Milestone',
  type: 'Type',
  key: 'Key',
  progress: 'Progress',
  created: 'Created',
  updated: 'Updated',
  due: 'Due date',
  none: 'No grouping',
};

/** What `grouping` groups by, as the Display menu names it. */
export function groupingLabel(
  grouping: ListGrouping,
  fields: readonly CustomField[],
): string {
  return isFieldKey(grouping)
    ? fieldName(grouping, fields)
    : GROUPING_LABELS[grouping];
}

/**
 * The epic a task belongs to for grouping: the epic itself for an epic, the
 * nearest epic above it otherwise, or `none`.
 */
export function laneOf(tasks: readonly Task[], task: Task): string {
  if (task.kind === 'epic') return task.id;
  return epicOf(tasks, task)?.id ?? 'none';
}

/**
 * A due date for people: Today, Tomorrow, Yesterday, a weekday within the
 * coming week, else the date (with the year when it is not this year's).
 */
export function dueText(due: string, today: string): string {
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  const days = Math.round((day(due) - day(today)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  const date = new Date(day(due));
  if (days > 1 && days < 7) {
    return date.toLocaleDateString(undefined, {
      weekday: 'short',
      timeZone: 'UTC',
    });
  }
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(due.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  });
}

/** A due date that has passed on a task that is not done. */
export function isOverdue(task: Task, today: string): boolean {
  return (
    task.dueDate !== null && task.dueDate < today && task.status !== 'done'
  );
}

/** A label as a small coloured chip with its name. */
export function labelChip(label: TaskLabel): HTMLSpanElement {
  const chip = el('span');
  chip.className = 'label-chip';
  chip.dataset.color = label.color;
  chip.textContent = label.name;
  return chip;
}
