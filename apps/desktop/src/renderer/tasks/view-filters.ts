import {
  taskFilter,
  DatabaseFilter,
  DEFAULT_VIEW_FILTERS,
  DUE_FILTERS,
  PRIORITY_FILTERS,
  type DueFilter,
  type PriorityFilter,
} from '@ariadne/contracts';
import { isFieldKey, isFieldFilter } from '../custom-fields/field-filters.ts';
import {
  TASK_SORTS,
  LIST_GROUPINGS,
  type ListGrouping,
  type TaskSort,
} from './task-fields.ts';
/** Task grouping and the database filter. Older windows also stored single choices here. */
export interface TaskFilters {
  filter?: DatabaseFilter;
  search?: string;
  priority: PriorityFilter;
  due: DueFilter;
  /** `any`, `none` (tasks without labels) or a label id. */
  label: string;
  /** `any`, `none` (tasks in no epic) or an epic's id: it and its tasks. */
  epic: string;
  /**
   * `any`, `current` (the current sprint: the open one that starts first),
   * `none` (the backlog: tasks in no sprint) or a sprint's id.
   */
  sprint: string;
  /** `any`, `none` (tasks in no milestone) or a milestone's id. */
  milestone: string;
  /** `any`, or a custom field and what it holds (stored by older views). */
  field: string;
  sort: TaskSort;
  /** The board in one row per epic, or not. */
  group: TaskGroup;
  /** What the list groups its tasks by (`task-groups.ts`). */
  listGroup: ListGrouping;
  /** Whether the list shows groups with no tasks in them. */
  emptyGroups: boolean;
}

const TASK_GROUPS = ['none', 'epic'] as const;
type TaskGroup = (typeof TASK_GROUPS)[number];

export const NO_FILTERS: TaskFilters = { ...DEFAULT_VIEW_FILTERS };

export const FILTERS_KEY = 'ariadne.tasks.filters';

/** True when some tasks may be hidden. */
export function isFiltered(filters: TaskFilters): boolean {
  return Boolean(
    filters.search?.trim() ||
    (filters.filter ?? taskFilter(filters)).items.length,
  );
}

/** Reads stored filters, dropping anything unknown. */
export function parseFilters(stored: string | null): TaskFilters {
  if (!stored) return { ...NO_FILTERS };
  try {
    return filtersFrom(JSON.parse(stored));
  } catch {
    return { ...NO_FILTERS };
  }
}

/** Filters from any value (stored or saved in a view), dropping anything unknown. */
export function filtersFrom(parsed: unknown): TaskFilters {
  if (typeof parsed !== 'object' || parsed === null) return { ...NO_FILTERS };
  const raw: Partial<Record<keyof TaskFilters, unknown>> = parsed;
  const pick = <T extends string>(
    options: readonly T[],
    value: unknown,
    or: T,
  ) => (options.includes(value as T) ? (value as T) : or);
  const id = (value: unknown) =>
    typeof value === 'string' && value.length <= 64 ? value : 'any';
  const filter = DatabaseFilter.safeParse(raw.filter).data;
  return {
    ...(filter ? { filter } : {}),
    priority: pick(PRIORITY_FILTERS, raw.priority, 'any'),
    due: pick(DUE_FILTERS, raw.due, 'any'),
    label: id(raw.label),
    epic: id(raw.epic),
    sprint: id(raw.sprint),
    milestone: id(raw.milestone),
    field: isFieldFilter(raw.field) ? raw.field : 'any',
    sort: isFieldKey(raw.sort)
      ? raw.sort
      : pick(TASK_SORTS, raw.sort, 'manual'),
    group: pick(TASK_GROUPS, raw.group, 'none'),
    listGroup: isFieldKey(raw.listGroup)
      ? raw.listGroup
      : pick(LIST_GROUPINGS, raw.listGroup, 'status'),
    emptyGroups: raw.emptyGroups !== false,
  };
}

/** The filters `storage` kept, or none when it can't be read. */
export function storedFilters(storage: Pick<Storage, 'getItem'>): TaskFilters {
  try {
    return parseFilters(storage.getItem(FILTERS_KEY));
  } catch {
    // Storage unavailable: show everything.
    return { ...NO_FILTERS };
  }
}
