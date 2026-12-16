import type { Command, CommandSource } from '../../commands/registry.ts';
import { fieldKey } from '../../custom-fields/field-filters.ts';
import {
  groupingLabel,
  LIST_GROUPINGS,
  sortLabel,
  TASK_SORTS,
  type ListGrouping,
  type TaskSort,
} from '../task-fields.ts';
import { cardProperties } from '../task-groups.ts';
import type { TasksContext } from '../tasks-context.ts';
import type { TaskDisplayMenu } from './task-display-menu.ts';

const keywords = ['display', 'view', 'tasks', 'list'];

/**
 * Ctrl+K's commands for the Display menu (#820) while the list or board
 * shows: open the menu, group the list by each field, order by each, show
 * or hide empty groups, and fold or show every group.
 */
export function createDisplayCommands({
  context,
  toolbar,
  foldAll,
  showing,
}: {
  context: TasksContext;
  toolbar: { display: TaskDisplayMenu; commands: Command[] };
  foldAll(folded: boolean): void;
  /** Whether the task list is in front, not an open task. */
  showing(): boolean;
}): CommandSource {
  return () => {
    const { layout, filters } = context;
    if (!showing()) return [];
    const { commands, display } = toolbar;
    if (layout !== 'list' && layout !== 'board' && layout !== 'gallery')
      return commands;
    const fields = cardProperties(context);
    const open: Command = {
      id: 'tasks.display',
      title: 'Display options',
      keywords: [...keywords, 'group', 'order', 'sort'],
      run: () => display.open(),
    };
    const orders = [...TASK_SORTS, ...fields.map((f) => fieldKey(f.id))].filter(
      (sort) => sort !== 'manual' || context.table.sorts.length > 0,
    );
    const orderBy = orders.map((sort: TaskSort): Command => ({
      id: `tasks.orderBy.${sort}`,
      title: `Order tasks by ${fields.find((p) => fieldKey(p.id) === sort)?.name ?? sortLabel(sort, context.fields)}`,
      keywords: [...keywords, 'sort', 'order'],
      run: () => display.set({ sort }),
    }));

    const groupings = [
      ...LIST_GROUPINGS,
      ...fields.map((f) => fieldKey(f.id)),
    ].filter(
      (grouping) =>
        grouping !==
        (layout === 'board' && filters.group === 'epic'
          ? 'epic'
          : filters.listGroup),
    );
    const groupBy = groupings.map((listGroup: ListGrouping): Command => ({
      id: `tasks.groupBy.${listGroup}`,
      title:
        listGroup === 'none'
          ? 'Show tasks without groups'
          : `Group tasks by ${fields.find((p) => fieldKey(p.id) === listGroup)?.name ?? groupingLabel(listGroup, context.fields)}`,
      keywords: [...keywords, 'group'],
      run: () => display.set({ listGroup }),
    }));
    if (filters.listGroup === 'none')
      return [...commands, open, ...groupBy, ...orderBy];
    return [
      ...commands,
      open,
      ...groupBy,
      ...orderBy,
      {
        id: 'tasks.emptyGroups',
        title: filters.emptyGroups ? 'Hide empty groups' : 'Show empty groups',
        keywords: [...keywords, 'group', 'empty'],
        run: () => display.set({ emptyGroups: !filters.emptyGroups }),
      },
      {
        id: 'tasks.foldGroups',
        title: 'Fold every group',
        keywords: [...keywords, 'collapse', 'group'],
        run: () => foldAll(true),
      },
      {
        id: 'tasks.unfoldGroups',
        title: 'Show every group',
        keywords: [...keywords, 'expand', 'unfold', 'group'],
        run: () => foldAll(false),
      },
    ];
  };
}
