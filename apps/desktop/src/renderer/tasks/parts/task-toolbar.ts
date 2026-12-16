import {
  type FilterCondition,
  DEFAULT_VIEW_SETTINGS,
  taskFilter,
  taskSorts,
} from '@ariadne/contracts';
import { QueryToolbar } from '../../databases/table-parts.ts';
import { queryProperties, tableProperties } from '../task-columns.ts';
import { NO_FILTERS } from '../view-filters.ts';
import { saveFilters, type TasksContext } from '../tasks-context.ts';
import { createTaskDisplayMenu } from './task-display-menu.ts';

// A removed option is no longer a constraint. Drop it before joining
// the remaining conditions, including in an OR group.
function dropMissing(context: TasksContext) {
  if (!context.tasksLoaded) return;
  const filters = context.filters;
  const filter = filters.filter ?? taskFilter(filters);
  if (!filter.items.length && !context.table.sorts.length) return;
  const properties = queryProperties(tableProperties(context));
  const columns = new Map(properties.map((p) => [p.id, p]));
  const known = (id: string) => id === 'title' || columns.has(id);
  const valid = (c: FilterCondition) => {
    const choices = columns.get(c.property)?.options.choices;
    return (
      known(c.property) &&
      (!choices ||
        typeof c.value !== 'string' ||
        choices.some((o) => o.id === c.value))
    );
  };
  const items: typeof filter.items = [];
  for (const item of filter.items) {
    if ('conditions' in item) {
      const conditions = item.conditions.filter(valid);
      if (conditions.length) items.push({ ...item, conditions });
    } else if (valid(item)) items.push(item);
  }
  if (JSON.stringify(items) !== JSON.stringify(filter.items)) {
    const { group, listGroup, emptyGroups, search = '' } = filters;
    context.filters = {
      ...NO_FILTERS,
      group,
      listGroup,
      emptyGroups,
      search,
      filter: { ...filter, items },
    };
    saveFilters(context);
  }
  const sorts = context.table.sorts.filter((s) => known(s.property));
  if (sorts.length !== context.table.sorts.length)
    context.table = { ...context.table, sorts };
}

export function createTaskToolbar(context: TasksContext) {
  function changed() {
    context.pinned.clear();
    context.remember();
    context.render();
  }
  const display = createTaskDisplayMenu(context, (change) => {
    if (context.layout === 'board' && change.listGroup) {
      change =
        change.listGroup === 'epic'
          ? { group: 'epic', listGroup: 'status' }
          : { ...change, group: 'none' };
    }
    context.filters = { ...context.filters, ...change, sort: 'manual' };
    if (change.sort)
      context.table = { ...context.table, sorts: taskSorts(change.sort) };
    changed();
  });
  const current = () => ({
    id: context.savedView ?? context.project ?? '*',
    settings: {
      ...DEFAULT_VIEW_SETTINGS,
      ...context.table,
      layout: context.layout,
      filter: context.filters.filter ?? taskFilter(context.filters),
    },
  });
  const toolbar = new QueryToolbar({
    display: display.element,
    properties: () => queryProperties(tableProperties(context)),
    connected: () => !context.offline,
    views: {
      current,
      change(update) {
        const { filter, sorts } = update(current().settings);
        const { listGroup, group, emptyGroups, search = '' } = context.filters;
        context.filters = {
          ...NO_FILTERS,
          listGroup,
          group,
          emptyGroups,
          filter,
          search,
        };
        context.table = { ...context.table, sorts };
        changed();
      },
    },
    searched(search) {
      context.pinned.clear();
      context.filters = { ...context.filters, search };
      context.render();
    },
  });
  toolbar.element.classList.add('task-filters');
  return {
    element: toolbar.element,
    display,
    open: () => toolbar.open('filter'),
    commands: [
      {
        id: 'tasks.openFilter',
        title: 'Filter tasks',
        run: () => toolbar.open('filter'),
      },
      {
        id: 'tasks.openSort',
        title: 'Sort tasks',
        run: () => toolbar.open('sort'),
      },
      {
        id: 'tasks.focusSearch',
        title: 'Search tasks in this view',
        run: () => toolbar.focusSearch(),
      },
    ],
    close: () => toolbar.close(),
    render() {
      dropMissing(context);
      display.render();
      toolbar.draw();
    },
  };
}
