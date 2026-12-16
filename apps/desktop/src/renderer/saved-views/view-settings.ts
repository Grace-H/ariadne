import {
  readViewSettings,
  taskFilter,
  taskSorts,
  viewSorts,
} from '@ariadne/contracts';
import type {
  SavedView,
  SavedViewSettings,
  TasksLayout,
} from '@ariadne/contracts';
import { storedLayout } from '../tasks/task-layout-switch.ts';
import {
  FILTERS_KEY,
  filtersFrom,
  storedFilters,
  type TaskFilters,
} from '../tasks/view-filters.ts';
import {
  savedTable,
  storedTable,
  TABLE_KEY,
  tableSettingsFrom,
  type TableSettings,
} from '../tasks/table-settings.ts';
import { CALENDAR_KEY, DATE_BY_KEY, ZOOM_KEY } from '../tasks/task-calendar.ts';
import { LAYOUT_KEY, type TasksContext } from '../tasks/tasks-context.ts';

/** What a task view shows: its layout, filters and order, and columns. */
export interface ViewSettings {
  layout: TasksLayout;
  dates?: TasksContext['dates'];
  filters: TaskFilters;
  table: TableSettings;
}

/** Which saved view each project showed last, by `scopeKey`. */
export const SHOWN_VIEWS_KEY = 'ariadne.tasks.savedViews';

/** The key a project's choices are kept under; `*` for all tasks. */
export const scopeKey = (project: string | undefined) => project ?? '*';

/** The views of the project shown, or of all tasks, in their order. */
export function viewsIn(
  views: readonly SavedView[],
  project: string | undefined,
): SavedView[] {
  return views.filter((view) => view.projectId === (project ?? null));
}

/** Settings as a saved view keeps them, always in the same shape. */
export function settingsOf({
  layout,
  filters,
  table,
  dates,
}: ViewSettings): SavedViewSettings {
  return {
    layout,
    ...dates,
    filter: filters.filter ?? taskFilter(filters),
    sorts: table.sorts,
    filters: {
      priority: filters.priority,
      due: filters.due,
      label: filters.label,
      epic: filters.epic,
      sprint: filters.sprint,
      milestone: filters.milestone,
      field: filters.field,
      sort: filters.sort,
      group: filters.group,
      listGroup: filters.listGroup,
      emptyGroups: filters.emptyGroups,
    },
    table: savedTable(table),
  };
}

/**
 * A saved view's settings, read like stored ones: filters and columns the
 * app no longer knows are dropped.
 */
export function readSettings(saved: SavedViewSettings): ViewSettings {
  const filters = filtersFrom(saved.filters);
  if (saved.filter?.items.length) filters.filter = saved.filter;
  return {
    layout: saved.layout,
    dates: datesFrom(saved),
    filters,
    table: tableSettingsFrom({
      ...saved.table,
      sorts: viewSorts({ ...saved, filters }),
    }),
  };
}

/** True when both show the same tasks in the same way. */
export function sameSettings(a: ViewSettings, b: ViewSettings): boolean {
  return JSON.stringify(settingsOf(a)) === JSON.stringify(settingsOf(b));
}

function datesFrom(value: unknown) {
  const { dateBy, calendarRange, timelineZoom } = readViewSettings(value);
  return { dateBy, calendarRange, timelineZoom };
}

function storedDates(storage: Pick<Storage, 'getItem'>) {
  try {
    return datesFrom({
      calendarRange: storage.getItem(CALENDAR_KEY),
      timelineZoom: storage.getItem(ZOOM_KEY),
      dateBy: storage.getItem(DATE_BY_KEY) || null,
    });
  } catch {
    // Storage unavailable: a month by Due.
    return datesFrom({});
  }
}

/** The view's own settings, kept from the last start. */
export function storedSettings(
  storage: Pick<Storage, 'getItem'>,
): ViewSettings {
  const layout = storedLayout(storage);
  const filters = storedFilters(storage);
  const table = storedTable(storage);
  if (layout !== 'table' && !filters.filter && filters.sort !== 'manual')
    table.sorts = taskSorts(filters.sort);
  return {
    layout,
    filters,
    dates: storedDates(storage),
    table,
  };
}

/** Keeps the view's own settings for the next start, if storage works. */
export function storeSettings(
  storage: Pick<Storage, 'setItem'>,
  { layout, filters, table, dates }: ViewSettings,
): void {
  try {
    storage.setItem(LAYOUT_KEY, layout);
    if (dates) {
      storage.setItem(CALENDAR_KEY, dates.calendarRange);
      storage.setItem(ZOOM_KEY, dates.timelineZoom);
      storage.setItem(DATE_BY_KEY, dates.dateBy ?? '');
    }
    storage.setItem(
      FILTERS_KEY,
      JSON.stringify({ ...filters, search: undefined }),
    );
    storage.setItem(TABLE_KEY, JSON.stringify(table));
  } catch {
    // Not remembered, but the view still changes.
  }
}

/** The saved view each project showed last, by `scopeKey`. */
export function storedShownViews(
  storage: Pick<Storage, 'getItem'>,
): Map<string, string> {
  try {
    const parsed: unknown = JSON.parse(
      storage.getItem(SHOWN_VIEWS_KEY) ?? '{}',
    );
    if (typeof parsed !== 'object' || parsed === null) return new Map();
    return new Map(
      // One per project at most; a few hundred is plenty.
      Object.entries(parsed)
        .slice(0, 500)
        .filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === 'string' && entry[1].length <= 64,
        ),
    );
  } catch {
    // Unreadable or unavailable: every project shows its own settings.
    return new Map();
  }
}

/** Keeps which saved view each project shows, if storage works. */
export function storeShownViews(
  storage: Pick<Storage, 'setItem'>,
  shown: ReadonlyMap<string, string>,
): void {
  try {
    storage.setItem(SHOWN_VIEWS_KEY, JSON.stringify(Object.fromEntries(shown)));
  } catch {
    // Not remembered: the next start shows the view's own settings.
  }
}
