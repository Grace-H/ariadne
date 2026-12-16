import { TASK_PRIORITIES } from './tasks.ts';
import type { DatabaseFilter, DatabaseSort } from './database-queries.ts';
import type { SavedViewSettings } from './saved-views.ts';

type Legacy = SavedViewSettings['filters'];

/** Translate pre-toolbar views once, including relative choices that must
 * still follow the clock and the current sprint after the upgrade. */
export function taskFilter(f: Legacy): DatabaseFilter {
  const items: DatabaseFilter['items'] = [];
  const choice = (property: string, value: string | undefined) => {
    if (!value || value === 'any') return;
    if (value === 'none') items.push({ property, operator: 'is_empty' });
    else
      items.push({
        property,
        operator: property === 'labels' ? 'contains' : 'is',
        value,
      });
  };
  choice('labels', f.label);
  choice('epic', f.epic);
  choice('milestone', f.milestone);
  if (f.sprint === 'current')
    items.push({ property: 'currentSprint', operator: 'is', value: true });
  else choice('sprint', f.sprint);
  if (f.priority === 'none' || f.priority === 'any')
    choice('priority', f.priority);
  else
    items.push({
      join: 'or',
      conditions: TASK_PRIORITIES.slice(
        TASK_PRIORITIES.indexOf(f.priority),
      ).map((value) => ({ property: 'priority', operator: 'is', value })),
    });
  if (f.due === 'none' || f.due === 'today') choice('due', f.due);
  else if (f.due !== 'any')
    items.push({ property: f.due, operator: 'is', value: true });
  const joined = f.field.replace(/^field:([^=]+)=/, '$1:');
  const cut = joined.indexOf(':');
  const property = cut < 0 ? '' : joined.slice(0, cut);
  const value = cut < 0 ? '' : joined.slice(cut + 1);
  if (property && value) {
    if (value === 'empty' || value === 'set')
      items.push({
        property,
        operator: value === 'empty' ? 'is_empty' : 'is_not_empty',
      });
    else choice(property, value);
  }
  return { join: 'and', items };
}

export function taskSorts(sort: string): DatabaseSort[] {
  if (sort === 'manual') return [];
  if (sort === 'due')
    return [
      { property: 'due', direction: 'ascending' },
      { property: 'priority', direction: 'descending' },
    ];
  const property = sort === 'newest' ? 'created' : sort.replace(/^field:/, '');
  return [
    {
      property,
      direction: ['priority', 'created', 'updated'].includes(property)
        ? 'descending'
        : 'ascending',
    },
  ];
}

export function viewSorts({
  layout,
  filters,
  table,
  sorts,
}: SavedViewSettings): DatabaseSort[] {
  if (sorts) return sorts;
  if (layout !== 'table') return taskSorts(filters.sort);
  if (table.sorts) return table.sorts;
  const old = table.sort;
  if (!old) return [];
  return [
    {
      property:
        old.column === 'parent' ? 'epic' : old.column.replace(/^field:/, ''),
      direction: old.direction === 'desc' ? 'descending' : 'ascending',
    },
  ];
}
