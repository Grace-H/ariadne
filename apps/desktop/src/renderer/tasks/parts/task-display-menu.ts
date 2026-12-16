import { fieldKey, fieldsInScope } from '../../custom-fields/field-filters.ts';
import { el } from '../../dom.ts';
import { icon } from '../../icons.ts';
import type { PickerChoice } from '../../picker/choices.ts';
import { createPicker } from '../../picker/picker.ts';
import { createFilterToggle } from '../task-filter-menu.ts';
import {
  groupingLabel,
  GROUPING_LABELS,
  LIST_GROUPINGS,
} from '../task-fields.ts';
import { type TaskFilters } from '../view-filters.ts';
import { groupingFields } from '../task-groups.ts';
import { columnsPart } from '../../databases/table-parts.ts';
import { tableProperties } from '../task-columns.ts';
import { saveFilters, type TasksContext } from '../tasks-context.ts';

export interface TaskDisplayMenu {
  /** The Display button and its popover. */
  readonly element: HTMLElement;
  /** Shows the choices for the layout shown; drops a field that is gone. */
  render(): void;
  /** Opens the popover, its first menu focused. */
  open(): void;
  /** Changes the grouping, ordering or empty groups, as the menu does. */
  set(change: Partial<TaskFilters>): void;
}

/** The board's own grouping: none, or a row per epic. */
const BOARD_GROUPS: readonly PickerChoice[] = [
  { value: 'none', text: 'No grouping' },
  { value: 'epic', text: 'Epic' },
];

/** Drops a grouping by a field that is gone, once fields are known. */
function dropLost(context: TasksContext, groups: PickerChoice[]): void {
  const { listGroup } = context.filters;
  const lostGroup = !groups.some((c) => c.value === listGroup);
  if (context.tasksLoaded && lostGroup) {
    context.filters = {
      ...context.filters,
      listGroup: 'status',
    };
    saveFilters(context);
    return;
  }
  // Until the fields load, keep a stored one so it survives.
  if (lostGroup) {
    groups.push({
      value: listGroup,
      text: groupingLabel(listGroup, context.fields),
    });
  }
}

/** The list's groupings: built-in ones, then the fields'. */
function listChoices(context: TasksContext) {
  const fields = fieldsInScope(context.fields, context.project);
  const listGroups: PickerChoice[] = [
    ...LIST_GROUPINGS.filter((g) => g !== 'none').map((value) => ({
      value,
      text: GROUPING_LABELS[value],
    })),
    ...groupingFields(fields).map((f) => ({
      value: fieldKey(f.id),
      text: f.name,
    })),
    { value: 'none', text: GROUPING_LABELS.none },
  ];
  return listGroups;
}

/**
 * Draws the table's part into `columns`: wrap and which columns show, the
 * keyboard back on what it was on.
 */
function renderColumns(context: TasksContext, columns: HTMLElement): void {
  const focusOn = (key: string | undefined) =>
    key &&
    columns
      .querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)
      ?.focus();
  const at = document.activeElement;
  const focus =
    at instanceof HTMLElement && columns.contains(at)
      ? at.dataset.focusKey
      : undefined;
  const apply: Parameters<typeof columnsPart>[2] = (changeIt, key) => {
    context.table = changeIt(context.table);
    context.remember();
    context.render();
    focusOn(key);
  };
  columns.replaceChildren(
    ...columnsPart(tableProperties(context), context.table, apply),
  );
  focusOn(focus);
}

/**
 * The Display menu of the list and board (#820), as Linear's display
 * options: what the list (or the board's rows) is grouped by and whether the list shows empty groups; for the
 * table, whether long text wraps and which columns show (#1172). The
 * calendar goes by day, so it shows none.
 * `change` applies a change to the filters and remembers it.
 */
export function createTaskDisplayMenu(
  context: TasksContext,
  change: (filters: Partial<TaskFilters>) => void,
): TaskDisplayMenu {
  const { toggle, panel, group, popover, count } = createFilterToggle({
    label: 'Display',
    panelId: 'task-display-panel',
    panelLabel: 'Display options',
  });
  // Display counts nothing: its badge stays hidden.
  count(0);
  toggle.classList.add('with-icon');
  toggle.prepend(icon('display'));
  toggle.title = 'Grouping';
  group.classList.add('task-display');

  const grouping = createPicker({
    className: 'field small',
    label: 'Grouping',
  });
  const empty = el('input', { type: 'checkbox' });
  const row = (name: string, control: HTMLElement) =>
    el(
      'div',
      { className: 'task-filter-row' },
      el('span', { className: 'task-filter-name', textContent: name }),
      control,
    );
  const emptyRow = el(
    'label',
    { className: 'task-display-check' },
    empty,
    'Show empty groups',
  );
  const groupRows = el(
    'div',
    { className: 'task-display-groups' },
    row('Grouping', grouping),

    emptyRow,
  );
  // The table's: wrap and which columns show (#1172).
  const columns = el('div', { className: 'db-display task-display-columns' });
  panel.append(groupRows, columns);

  grouping.addEventListener('change', () =>
    change(
      context.layout === 'board'
        ? { group: grouping.value === 'epic' ? 'epic' : 'none' }
        : { listGroup: grouping.value as TaskFilters['listGroup'] },
    ),
  );
  empty.addEventListener('change', () =>
    change({ emptyGroups: empty.checked }),
  );

  function render(): void {
    const { layout } = context;
    const table = layout === 'table';
    group.hidden = layout === 'calendar';
    groupRows.hidden = table;
    columns.hidden = !table;
    toggle.title = table ? 'Columns and wrapping' : 'Grouping';
    if (table) {
      renderColumns(context, columns);
      return;
    }
    columns.replaceChildren();
    const listGroups = listChoices(context);
    dropLost(context, listGroups);
    const board = layout === 'board';
    grouping.setChoices(board ? BOARD_GROUPS : listGroups);
    grouping.value = board ? context.filters.group : context.filters.listGroup;

    empty.checked = context.filters.emptyGroups;
    emptyRow.hidden = board || context.filters.listGroup === 'none';
    if (emptyRow.hidden && emptyRow.contains(document.activeElement)) {
      grouping.focus();
    }
  }

  return {
    element: group,
    render,
    open() {
      if (group.hidden) return;
      popover.show();
      if (columns.hidden) grouping.focus();
      else columns.querySelector<HTMLElement>('input, button')?.focus();
    },
    set: change,
  };
}
