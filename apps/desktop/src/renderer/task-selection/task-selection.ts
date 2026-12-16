import type { BulkTaskChange, TaskStatus } from '@ariadne/contracts';
import type { Asked } from '../latest-answer.ts';
import { isFiltered } from '../tasks/view-filters.ts';
import { didAction } from '../tips/actions.ts';
import { tableContent } from '../tasks/task-columns.ts';
import { listOrder } from '../tasks/task-groups.ts';
import { STATUS_LABELS } from '../tasks/task-moves.ts';
import {
  boardStatuses,
  grouped,
  shownColumns,
  visible,
  type TasksContext,
} from '../tasks/tasks-context.ts';
import { taskRowBar } from './parts/row-bar.ts';
import { el } from '../dom.ts';
import { createBulkBar } from './parts/bulk-bar.ts';
import { followSelectInput, selectEvery } from './parts/select-input.ts';
import {
  changeWords,
  clicked,
  kept,
  NOTHING,
  tasksWord,
  type ClickKeys,
  type Selected,
} from './parts/selection.ts';

export { bulkChoices, changeOf, statusValue } from './parts/selection.ts';
// A database's table selects its rows the same way (#998).
export {
  clicked,
  kept,
  NOTHING,
  type ClickKeys,
  type Selected,
} from './parts/selection.ts';

export interface TaskSelection {
  /** The bar that changes the selected tasks; shown while any are. */
  readonly bar: HTMLElement;
  /** Keeps only the tasks still shown selected, and draws the bar. */
  render(): void;
  /** Selects nothing. */
  clear(): void;
  /**
   * Makes `change` to every selected task, or to tasks `ids` (the one with
   * focus) when given; Undo (Ctrl+Z) takes it back.
   */
  change(change: BulkTaskChange, ids?: readonly string[]): void;
  /** Selects task `id`, or unselects it. */
  toggle(id: string): void;
  /** A click on task `id`'s box, or with Ctrl or Shift: picks it, or a range. */
  pick(id: string, keys: ClickKeys): void;
  /** Every task shown (`on`), or none, as the table's heading box asks. */
  selectAll(on: boolean): void;
  /** Shift with Up or Down in the table: selects on from `from` to `to`. */
  extend(from: string, to: string): void;
  /** Undoes the last change; false when there is none. */
  undo(): boolean;
}

/**
 * Marks a row, table row or card as selected: `data-selected` for the eye,
 * and a description on its key or card button for screen readers.
 */
export function markSelected(
  context: TasksContext,
  row: HTMLElement,
  named: HTMLElement,
): void {
  const id = row.dataset.id;
  if (id === undefined || !context.selected.has(id)) return;
  row.dataset.selected = 'true';
  named.setAttribute('aria-description', 'Selected');
}

/** The tasks the layout shows, in the order it shows them; none on the calendar. */
export function shownOrder(context: TasksContext): string[] {
  if (context.layout === 'calendar') return [];
  if (context.layout === 'list') return listOrder(context);
  if (context.layout === 'table') {
    return tableContent(context).rows.map((row) => row.id);
  }
  const columns = shownColumns(context);
  // A grouped board shows epics as rows, not cards.
  return boardStatuses(context)
    .flatMap((status) => columns[status.id] ?? [])
    .filter((task) => !grouped(context) || task.kind !== 'epic')
    .map((task) => task.id);
}

/** Keeping a selection only needs membership. Building the table again
 * for its sort order used to double the work on every draw. */
function keepShown(state: Selected, context: TasksContext): Selected {
  if (!state.ids.size) return state;
  const ids =
    context.layout === 'table'
      ? visible(context).map((task) => task.id)
      : shownOrder(context);
  return kept(state, ids);
}

/**
 * The first task shown after the last of `ids`, else the one before them;
 * a database's table finds its next row the same way (#998).
 */
export function nextShown(
  order: readonly string[],
  ids: ReadonlySet<string>,
): string | undefined {
  const last = order.findLastIndex((id) => ids.has(id));
  return (
    order.slice(last + 1).find((id) => !ids.has(id)) ??
    order.slice(0, last).findLast((id) => !ids.has(id))
  );
}

/**
 * Keeps keyboard users in place once the bar went with the tasks it
 * deleted, as deleting one row does: on `next`, else the field that adds.
 */
function focusAfter(
  context: TasksContext,
  pane: HTMLElement,
  next: string | undefined,
): void {
  if (next) context.focusKey(`${next}:open`);
  const at = document.activeElement;
  if (!pane.contains(at) || at?.closest('.task-bulk-bar'))
    pane.querySelector<HTMLElement>('.new-task')?.focus();
}

/** Moves tasks `ids` to the trash, and offers to bring them back. */
async function trashTasks(context: TasksContext, ids: string[]): Promise<void> {
  const { trashed } = await context.api.call('tasks.deleteMany', { ids });
  context.tasksChanged();
  context.deleted(`Moved ${tasksWord(ids.length)} to the trash.`, trashed);
}

/** How a change's words name a label or project. */
const names = (context: TasksContext) => ({
  label: (id: string) =>
    context.labels.find((l) => l.id === id)?.name ?? 'Label',
  project: (id: string) =>
    context.projects().find((p) => p.id === id)?.name ?? 'a project',
  status: (change: { status: TaskStatus; statusId?: string | undefined }) =>
    context.statuses.find((s) => s.id === change.statusId)?.name ??
    STATUS_LABELS[change.status],
});

/** What the bar's pickers offer: the labels, projects and statuses. */
const barChoices = (context: TasksContext) => ({
  labels: context.labels,
  projects: context.projects(),
  statuses: boardStatuses(context),
});

/**
 * Sends `change` for tasks `ids` and keeps them in view. Returns what undoes
 * it, or false when it failed.
 */
async function sendChange(
  context: TasksContext,
  change: BulkTaskChange,
  ids: readonly string[],
): Promise<string | undefined | false> {
  context.changes.drop();
  if (isFiltered(context.filters)) for (const id of ids) context.pinned.add(id);
  try {
    const result = await context.api.call('tasks.changeMany', {
      ids: [...ids],
      change,
    });
    context.merge(result.changed);
    context.announce(changeWords(change, ids.length, names(context)));
    return result.undo ?? undefined;
  } catch (error) {
    context.announce(`Could not change the ${tasksWord(ids.length)}.`);
    context.onError(error);
    await context.refresh();
    return false;
  }
}

/** `state` grown from row `from` to row `to`, as Shift+arrow does. */
function extended(
  state: Selected,
  order: readonly string[],
  from: string,
  to: string,
): Selected {
  // The first step picks the row it starts from too.
  const start =
    state.anchor === undefined
      ? clicked(state, order, from, { toggle: true, range: false })
      : state;
  return clicked(start, order, to, { toggle: false, range: true });
}

/**
 * Selecting several tasks in the list, the table or the board
 * (`parts/select-input.ts`), and the bar that changes them all in one host
 * call (`parts/bulk-bar.ts`), which one undo takes back.
 */
export function createTaskSelection(
  context: TasksContext,
  pane: HTMLElement,
): TaskSelection {
  let state: Selected = NOTHING;
  /** What undoes the last change, while the tasks stay selected (or focused). */
  let undo: string | undefined;
  /** The last change went to the focused task: undone until another comes. */
  let undoFocused: Asked | undefined;
  /** A change, delete or undo on its way; the bar waits for it. */
  let busy = false;
  const actions = {
    change: (change: BulkTaskChange) =>
      context.run(apply(change, [...state.ids])),
    delete: () => context.run(deleteSelected()),
    undo: () => context.run(undoLast()),
    clear: () => select(NOTHING),
  };
  const { element, draw } = selectionBars(context, actions);
  const drawBar = () => draw(state.ids.size, busy, !!undo);
  function setState(next: Selected): void {
    state = next;
    context.selected = next.ids;
    if (next.ids.size === 0) undo = undefined;
  }

  function select(next: Selected): void {
    if (next.ids.size > 1) didAction('tasks-selected');
    if (undoFocused) undo = undoFocused = undefined;
    setState(next);
    context.render();
  }

  /** Runs `work` with the bar waiting, then draws it again. */
  async function waiting(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    drawBar();
    try {
      await work();
    } finally {
      busy = false;
      drawBar();
    }
  }

  /** Sends `change` for tasks `ids`; Undo takes it back. */
  const apply = (change: BulkTaskChange, ids: readonly string[]) =>
    waiting(async () => {
      if (!ids.length) return;
      const undoes = await sendChange(context, change, ids);
      if (undoes === false) return;
      undo = undoes;
      undoFocused = state.ids.size === 0 ? context.changes.last() : undefined;
    });

  const deleteSelected = () =>
    waiting(async () => {
      const ids = [...state.ids];
      if (!ids.length) return;
      const next = nextShown(shownOrder(context), state.ids);
      context.changes.drop();
      try {
        await trashTasks(context, ids);
        setState(NOTHING);
      } finally {
        await context.refresh();
      }
      if (element.contains(document.activeElement))
        focusAfter(context, pane, next);
    });

  const undoLast = () =>
    waiting(async () => {
      const id = undo;
      if (id === undefined) return;
      undo = undefined;
      context.changes.drop();
      try {
        await context.api.call('tasks.undoMany', { undo: id });
        context.announce('Change undone.');
      } finally {
        await context.refresh();
      }
    });

  const input = {
    pane,
    root: context.root,
    order: () => shownOrder(context),
    selected: () => state,
    select,
    undo: () => {
      if (undo === undefined || busy || undoFocused?.stale())
        return context.undoDelete();
      context.run(undoLast());
      return true;
    },
    announce: context.announce,
  };
  followSelectInput(input);

  return {
    bar: element,
    change: (change, ids = [...state.ids]) => context.run(apply(change, ids)),
    toggle: (id) =>
      select(
        clicked(state, shownOrder(context), id, { toggle: true, range: false }),
      ),
    pick: (id, keys) => select(clicked(state, shownOrder(context), id, keys)),
    selectAll: (on) => (on ? selectEvery(input) : select(NOTHING)),
    extend: (from, to) =>
      select(extended(state, shownOrder(context), from, to)),
    undo: () => input.undo(),
    render() {
      const next = keepShown(state, context);
      if (next !== state) setState(next);
      drawBar();
    },
    clear() {
      setState(NOTHING);
      drawBar();
    },
  };
}

function selectionBars(
  context: TasksContext,
  actions: Parameters<typeof taskRowBar>[1],
) {
  const bar = createBulkBar({ ...actions, today: context.today });
  const rows = taskRowBar(context, actions);
  const element = el('div', {}, bar.element, rows.element);

  return {
    element,
    draw(count: number, busy: boolean, canUndo: boolean) {
      const table = context.layout === 'table';
      if (!table || !count || context.offline) rows.close();
      rows.draw({
        count: table ? count : 0,
        busy,
        canUndo,
        connected: !context.offline,
      });
      bar.draw({
        count: table ? 0 : count,
        busy,
        canUndo,
        ...barChoices(context),
      });
    },
  };
}
