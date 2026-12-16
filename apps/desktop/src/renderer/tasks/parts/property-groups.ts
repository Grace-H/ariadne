import { isSetByAriadne, type Property } from '@ariadne/contracts';
import { groupRows, valueForGroup } from '@ariadne/database';
import type { GroupSource, ListGroup } from '../task-groups.ts';
import {
  columnChange,
  isTaskColumn,
  isReadOnly,
  taskRows,
} from '../task-columns.ts';
import { boardOrder } from '../task-moves.ts';

export function propertyGroups(
  property: Property,
  source: GroupSource,
): ListGroup[] {
  const { byId: tasks, rowOf: row } = taskRows(
    source.all,
    source.statuses,
    source.worked,
  );
  const rows = [...source.tasks];
  if (!source.ordered) rows.sort(boardOrder);
  const groups = groupRows(rows.map(row), property, { dates: 'day' });
  // Keep the list's empty choice last. Escape arbitrary keys so they cannot
  // collide with the separators used for focus on a repeated card.
  const keyOf = (key: string) =>
    key
      .replaceAll('%', '%25')
      .replaceAll(':', '%3A')
      .replaceAll('~', '%7E')
      .replaceAll('|', '%7C');
  const raw = new Map(groups.map((g) => [keyOf(g.key), g.key]));
  const writable = !isSetByAriadne(property.type) && !isReadOnly(property.id);
  return groups
    .filter((g) => property.id !== 'type' || g.key)
    .sort((a, b) => Number(!a.key) - Number(!b.key))
    .map((group) => ({
      key: keyOf(group.key),
      name: group.name,
      tasks: group.rows.map((r) => tasks.get(r.id)!),
      adds:
        writable &&
        (property.id === 'type' || source.project === property.databaseId),
      moveIn(task, from) {
        if (isTaskColumn(property.id)) {
          const change = columnChange(property.id, group.key, task, source.all);
          return change.kind === 'fields'
            ? { fields: change.fields }
            : undefined;
        }
        if (!writable || task.projectId !== property.databaseId) return;
        const value = valueForGroup(
          row(task),
          property,
          from === undefined ? '' : (raw.get(from) ?? ''),
          group.key,
        );
        if (value !== undefined)
          return { fields: { fieldValues: { [property.id]: value } } };
      },
    }));
}
