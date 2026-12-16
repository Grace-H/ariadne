import {
  isSetByAriadne,
  TASK_PRIORITIES,
  type Property,
  type PropertyValue,
  type BulkTaskChange,
} from '@ariadne/contracts';
import { common, createRowBulkBar } from '../../databases/table-parts.ts';
import { createEditors } from '../../databases/property-editors.ts';
import {
  tableContent,
  tableProperties,
  isReadOnly,
  isTaskColumn,
  statusChange,
} from '../../tasks/task-columns.ts';
import { boardStatuses, type TasksContext } from '../../tasks/tasks-context.ts';

interface Actions {
  change(change: BulkTaskChange): void;
  undo(): void;
  clear(): void;
  delete(): void;
}

function changeOf(
  property: Property,
  value: PropertyValue | null,
  context: TasksContext,
): BulkTaskChange | undefined {
  const id = property.id;
  const choice = typeof value === 'string' ? value : null;
  if (!isTaskColumn(id))
    return { field: 'property', fields: { fieldValues: { [id]: value } } };
  switch (id) {
    case 'status': {
      const move = statusChange(value, boardStatuses(context));
      if (move.kind === 'status')
        return {
          field: 'status',
          status: move.status,
          statusId: move.statusId,
        };
      context.announce('A task always has a status.');
      return;
    }
    case 'priority':
      return {
        field: 'priority',
        priority: TASK_PRIORITIES.find((p) => p === value) ?? 'none',
      };
    case 'due':
      return { field: 'dueDate', dueDate: dueDay(value) };
    case 'labels':
      return {
        field: 'property',
        fields: { labels: Array.isArray(value) ? value : [] },
      };
    case 'sprint':
      return { field: 'property', fields: { sprintId: choice } };
    case 'milestone':
      return { field: 'property', fields: { milestoneId: choice } };
    case 'epic':
      return { field: 'property', fields: { parentId: choice } };
    case 'type':
      return {
        field: 'property',
        fields: { kind: choice === 'epic' ? 'epic' : 'task' },
      };
    default:
      return;
  }
}

export function taskRowBar(context: TasksContext, actions: Actions) {
  const settable = () => {
    const owners = new Set(
      context.tasks
        .filter((t) => context.selected.has(t.id))
        .map((t) => t.projectId),
    );
    return tableProperties(context).filter((p) =>
      isTaskColumn(p.id)
        ? !isReadOnly(p.id)
        : !isSetByAriadne(p.type) &&
          owners.size === 1 &&
          owners.has(p.databaseId),
    );
  };
  let selected: ReadonlySet<string>;
  const bar = createRowBulkBar(
    {
      ...actions,
      set(property) {
        if (bar.element.ariaBusy === 'true' || context.offline) return;
        selected = context.selected;
        editors.edit(property);
      },
    },
    settable,
  );
  const editors = createEditors({
    api: context.api,
    showError: context.onError,
    current: () => {
      const { rows, properties } = tableContent(context);
      const chosen = rows.filter((row) => selected.has(row.id));
      const first = chosen[0];
      if (!first) return;
      const values = Object.fromEntries(
        properties.flatMap((p) => {
          const value = common(chosen, p.id);
          return value === undefined ? [] : [[p.id, value]];
        }),
      );
      return {
        ...first,
        values,
        properties,
        databaseId: context.project ?? '',
      };
    },
    rowId: () => 'selected',
    cell: () => bar.setButton,
    choiceMaker: (p) => (isTaskColumn(p.id) ? null : undefined),
    store: (property, value) => {
      if (selected !== context.selected || context.offline) return;
      const change = changeOf(property, value, context);
      if (change) actions.change(change);
    },
    added: () => undefined,
    closed: () => undefined,
  });
  return { ...bar, close: () => editors.close() };
}

function dueDay(value: PropertyValue | null) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value.start.slice(0, 10)
    : null;
}
