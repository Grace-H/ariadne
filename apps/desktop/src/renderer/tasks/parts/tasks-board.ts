import { stageOf, type ProjectTaskStatus, type Task } from '@ariadne/contracts';
import type { TaskControls } from '../task-controls.ts';
import { createTaskDrag } from '../task-drag.ts';
import { laneOf, sortLabel } from '../task-fields.ts';
import { dropIndex } from '../task-moves.ts';
import {
  columnKeyOf,
  moveTo,
  tasksInStatus,
} from '../../task-statuses/statuses.ts';
import type { NewTaskTarget } from '../../new-task.ts';
import { markSelected } from '../../task-selection/task-selection.ts';
import { statusHead, type StatusHead } from '../../task-marks/task-marks.ts';
import { didAction } from '../../tips/actions.ts';
import {
  createVirtualList,
  markPosition,
  type VirtualList,
} from '../../virtual-list/virtual-list.ts';
import {
  boardStatuses,
  grouped,
  laneFor,
  scoped,
  shownColumns,
  statusCount,
  TASK_KEYS,
  byKeyboard,
  visible,
  type TasksContext,
} from '../tasks-context.ts';

export interface TasksBoard {
  readonly element: HTMLElement;
  /** Says how to move cards; shown above the board. */
  readonly hint: HTMLElement;
  /** The card being dragged, if any. Redraws wait while one is. */
  readonly dragging: string | undefined;
  /** Ends a drag the card never heard the end of. */
  endStrayDrag(): void;
  /** Draws the columns, or nothing when another layout shows. */
  render(): void;
  /** Draws a task's card and scrolls to it; false if the board doesn't show it. */
  reveal(id: string): boolean;
}

/** One status column, in a row of its own or of an epic's. */
interface Column {
  readonly element: HTMLElement;
  readonly head: StatusHead;
  readonly cards: VirtualList<Task>;
  /** How many cards it shows, drawn or not. */
  size: number;
}

/** J and K move between cards as Down and Up do (#818). */
const CARD_KEYS: Partial<Record<string, string>> = {
  j: 'ArrowDown',
  J: 'ArrowDown',
  k: 'ArrowUp',
  K: 'ArrowUp',
};

/** A column's key: its row (an epic, `none`, or the plain board's) and status. */
const columnKey = (status: ProjectTaskStatus, lane?: string) =>
  `${lane ?? ''}/${status.id}`;

/**
 * The tasks as a board: one column per status, or a row of columns per epic
 * when grouped. Cards move by dragging or with Alt and the arrow keys.
 */
export function createTasksBoard(
  context: TasksContext,
  controls: TaskControls,
  /** Draws what waited for the drag to end. */
  drawWaiting: () => void,
  /** Starts adding a task to a column, from its +. */
  addIn: (target: NewTaskTarget) => void,
): TasksBoard {
  const { root } = context;
  const board = document.createElement('div');
  board.className = 'task-board';
  const hint = document.createElement('p');
  hint.id = 'task-board-hint';
  hint.className = 'task-board-hint';
  hint.textContent =
    'Drag cards to move them, or press Alt and an arrow key on a selected card.';
  const drag = createTaskDrag(root, () => {
    for (const marker of root.querySelectorAll('.drop-marker')) marker.remove();
    drawWaiting();
  });

  /** Alt+Up or Down: swaps `task` with the card shown next to it. */
  function swapWithNeighbour(
    task: Task,
    current: ProjectTaskStatus,
    { cards, index, down }: { cards: Task[]; index: number; down: boolean },
  ): { target: ProjectTaskStatus; to: number } | boolean {
    const { filters } = context;
    if (filters.sort !== 'manual') {
      context.announce(
        `Sorted by ${sortLabel(filters.sort, context.fields).toLowerCase()}. Choose Manual order to reorder cards.`,
      );
      return true;
    }
    const neighbour = cards[index + (down ? 1 : -1)];
    if (!neighbour) return true;
    const others = tasksInStatus(context.tasks, current).filter(
      (t) => t.id !== task.id,
    );
    return { target: current, to: others.indexOf(neighbour) + (down ? 1 : 0) };
  }

  /**
   * Where Alt and an arrow key send `task`: the status it goes to and its
   * place there, or whether the key was handled with no move (true) or not
   * at all (false). Up and down swap it with the card shown next to it,
   * wherever hidden cards sit.
   */
  function nudgeTarget(
    task: Task,
    key: string,
    lane: string | undefined,
  ): { target: ProjectTaskStatus; to: number | undefined } | boolean {
    const { filters } = context;
    const shown = shownColumns(context, lane);
    const statuses = boardStatuses(context);
    const here = columnKeyOf(task, statuses);
    const index = (shown[here] ?? []).findIndex((t) => t.id === task.id);
    const column = statuses.findIndex((s) => s.id === here);
    const current = statuses[column];
    if (!current) return false;
    if (key === 'ArrowUp' || key === 'ArrowDown')
      return swapWithNeighbour(task, current, {
        cards: shown[here] ?? [],
        index,
        down: key === 'ArrowDown',
      });
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
    const next = statuses[column + (key === 'ArrowLeft' ? -1 : 1)];
    if (!next) return true;
    if (filters.sort !== 'manual') return { target: next, to: undefined };
    // Beside the card at the same height in the next column.
    const beside = (shown[next.id] ?? [])[index];
    const there = tasksInStatus(context.tasks, next);
    return { target: next, to: beside ? there.indexOf(beside) : there.length };
  }

  /** Moves a card with Alt and an arrow key, and says where it went. */
  function nudge(task: Task, key: string): boolean {
    const lane = laneFor(context, task);
    const result = nudgeTarget(task, key, lane);
    if (typeof result === 'boolean') return result;
    const { target, to } = result;
    // A question about open subtasks speaks for itself.
    const dest = moveTo(target);
    if (!context.move(task.id, dest.status, to, { statusId: dest.statusId }))
      return true;
    const column = shownColumns(context, lane)[target.id] ?? [];
    const at = column.findIndex((t) => t.id === task.id);
    context.announce(
      `${task.key} moved to ${target.name}, ${at + 1} of ${column.length}.`,
    );
    return true;
  }

  /** Puts focus on another card with a plain arrow key. */
  function step(task: Task, key: string): boolean {
    const columns = shownColumns(context, laneFor(context, task));
    const statuses = boardStatuses(context);
    const here = columnKeyOf(task, statuses);
    const cardsHere = columns[here] ?? [];
    const index = cardsHere.findIndex((t) => t.id === task.id);
    const column = statuses.findIndex((s) => s.id === here);
    let target: Task | undefined;
    if (key === 'ArrowUp') target = cardsHere[index - 1];
    else if (key === 'ArrowDown') target = cardsHere[index + 1];
    else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      // The nearest card in the next column that has any.
      const delta = key === 'ArrowLeft' ? -1 : 1;
      for (let c = column + delta; !target && statuses[c]; c += delta) {
        const cards = columns[statuses[c]?.id ?? ''] ?? [];
        target = cards[Math.min(index, cards.length - 1)];
      }
    } else return false;
    // Nothing there: let the key scroll the page as usual.
    if (!target) return false;
    context.focusKey(`${target.id}:open`);
    return true;
  }

  /**
   * The rows of a grouped board: each epic the filters let through, in
   * board order, then `none` for tasks in no epic if any show.
   */
  function lanes(): string[] {
    const { tasks } = context;
    const shown = visible(context);
    // A task the filters let through keeps its row, even when the epic
    // itself does not match them.
    const wanted = new Set(
      shown.map((t) => (t.kind === 'epic' ? t.id : laneOf(tasks, t))),
    );
    const ids = tasks
      .filter((t) => t.kind === 'epic' && wanted.has(t.id))
      .map((t) => t.id);
    if (wanted.has('none')) ids.push('none');
    return ids;
  }

  /** One row of a grouped board: the epic, its progress, and its columns. */
  function lane(id: string): HTMLElement {
    const { tasks } = context;
    const epic = tasks.find((t) => t.id === id);
    const section = document.createElement('section');
    section.className = 'task-lane';
    section.dataset.lane = id;
    const head = document.createElement('div');
    head.className = 'task-lane-head';
    const title = document.createElement('h2');
    title.id = `lane-${id}`;
    if (epic) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'task-lane-open';
      open.dataset.focusKey = `${epic.id}:lane`;
      const key = document.createElement('span');
      key.className = 'task-key';
      key.textContent = epic.key;
      const name = document.createElement('span');
      name.textContent = epic.title || 'Untitled';
      open.append(key, name);
      open.addEventListener('click', () =>
        context.run(context.openTask(epic.id)),
      );
      title.append(open);
      head.append(title, ...controls.treeBadges(epic));
      if (epic.status === 'done') section.dataset.done = 'true';
    } else {
      title.textContent = 'No epic';
      head.append(title);
    }
    const members = scoped(context).filter(
      (t) => t.kind !== 'epic' && laneOf(tasks, t) === id,
    );
    const statuses = boardStatuses(context);
    const totals = new Map<string, number>();
    for (const t of members) {
      const key = columnKeyOf(t, statuses);
      totals.set(key, (totals.get(key) ?? 0) + 1);
    }
    const shown = shownColumns(context, id);
    const row = document.createElement('div');
    row.className = 'task-lane-columns';
    row.append(
      ...statuses.map((s) =>
        fill(s, shown[s.id] ?? [], totals.get(s.id) ?? 0, id),
      ),
    );
    section.setAttribute('aria-labelledby', title.id);
    section.append(head, row);
    return section;
  }

  /** The columns drawn, by `columnKey`; each keeps its cards' heights. */
  const columns = new Map<string, Column>();
  /** Columns the last render used; the others are thrown away. */
  let used = new Set<string>();

  /** Shows `cards` in a status column, made the first time it is needed. */
  function fill(
    status: ProjectTaskStatus,
    cards: Task[],
    total: number,
    lane?: string,
  ): HTMLElement {
    const key = columnKey(status, lane);
    let column = columns.get(key);
    if (!column) {
      column = boardColumn(status, lane);
      columns.set(key, column);
    }
    used.add(key);
    column.head.setCount(statusCount(context, cards.length, total));
    column.size = cards.length;
    column.cards.setItems(cards);
    return column.element;
  }

  /** Throws away the columns not in `keep`, with their cards. */
  function prune(keep: ReadonlySet<string>): void {
    for (const [key, column] of columns) {
      if (keep.has(key)) continue;
      column.cards.dispose();
      columns.delete(key);
    }
  }

  /**
   * One status column of the board, or of one row of a grouped board. Cards
   * only move within their row there: the row comes from the epic. A long
   * column draws only the cards in view.
   */
  function boardColumn(status: ProjectTaskStatus, lane?: string): Column {
    const column = document.createElement('section');
    column.className = 'task-column';
    column.dataset.status = stageOf(status.kind);
    const title = document.createElement(lane === undefined ? 'h2' : 'h3');
    title.id =
      lane === undefined ? `board-${status.id}` : `board-${lane}-${status.id}`;
    /** The dragged card belongs in this column's row. */
    const accepts = () => {
      if (lane === undefined) return true;
      const task = context.tasks.find((t) => t.id === drag.id);
      return task !== undefined && laneOf(context.tasks, task) === lane;
    };
    // A grouped board's row has no + yet: a task added there needs its epic.
    const head = statusHead(
      status,
      title,
      lane === undefined
        ? () => {
            const to = moveTo(status);
            addIn({ name: status.name, ...to });
          }
        : undefined,
    );
    const list = document.createElement('ul');
    list.setAttribute('aria-labelledby', title.id);
    column.append(head.element, list);
    const shown: Column = {
      element: column,
      head,
      size: 0,
      cards: createVirtualList<Task>({
        container: list,
        key: (task) => task.id,
        // Only some cards are drawn: each tells its place in the column.
        render: (task, index) => {
          return markPosition(card(task), index, shown.size);
        },
        spacer: () => document.createElement('li'),
        // The dragged card stays drawn while the board scrolls under it.
        keep: () => [drag.id],
        // A card with a line of fields and a label, in tasks.css.
        rowHeight: 110,
      }),
    };

    const marker = document.createElement('li');
    marker.className = 'drop-marker';
    marker.setAttribute('aria-hidden', 'true');
    /** Where the dragged card would land at height `y`. */
    const indexAt = (y: number) => {
      const others = [
        ...list.querySelectorAll<HTMLElement>('li.task-card'),
      ].filter((li) => li.dataset.id !== drag.id);
      const index = dropIndex(
        others.map((li) => {
          const box = li.getBoundingClientRect();
          return box.top + box.height / 2;
        }),
        y,
      );
      return { index, before: others[index] };
    };
    column.addEventListener('dragover', (event) => {
      if (!drag.id || !accepts()) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
      for (const other of root.querySelectorAll('.drop-marker')) {
        if (other !== marker) other.remove();
      }
      const { before } = indexAt(event.clientY);
      if (before) list.insertBefore(marker, before);
      else list.append(marker);
    });
    column.addEventListener('dragleave', (event) => {
      // Crossing into a card inside the column keeps the marker.
      const to = event.relatedTarget as Node | null;
      if (to && !column.contains(to)) marker.remove();
    });
    column.addEventListener('drop', (event) => {
      if (!drag.id || !accepts()) return;
      event.preventDefault();
      const id = drag.id;
      // The cards on screen may be older than `tasks` (redraws wait for the
      // drop), so land before the card the marker showed, wherever it is now.
      const beforeId = indexAt(event.clientY).before?.dataset.id;
      drag.end();
      const others = tasksInStatus(context.tasks, status).filter(
        (t) => t.id !== id,
      );
      const at = others.findIndex((t) => t.id === beforeId);
      // Below the last card shown, not below every hidden one too.
      const shownHere = shownColumns(context, lane)[status.id] ?? [];
      const last = shownHere.filter((t) => t.id !== id).at(-1);
      const end = last ? others.indexOf(last) + 1 : others.length;
      // A sorted column has no order of its own: the card only changes status.
      const dest = moveTo(status);
      if (context.filters.sort !== 'manual')
        context.move(id, dest.status, undefined, {
          statusId: dest.statusId,
        });
      else
        context.move(id, dest.status, at < 0 ? end : at, {
          statusId: dest.statusId,
        });
    });
    return shown;
  }

  function card(task: Task): HTMLLIElement {
    const item = document.createElement('li');
    item.className = 'task-card';
    item.dataset.id = task.id;
    drag.draggable(item, task);

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'task-card-open';
    open.dataset.focusKey = `${task.id}:open`;
    open.setAttribute('aria-describedby', hint.id);
    open.setAttribute(
      'aria-keyshortcuts',
      `${TASK_KEYS} Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight`,
    );
    const key = document.createElement('span');
    key.className = 'task-key';
    key.textContent = task.key;
    const title = document.createElement('span');
    title.className = 'task-card-title';
    title.textContent = context.typing.get(task.id) ?? task.title;
    if (!title.textContent) {
      title.textContent = 'Untitled';
      title.dataset.empty = 'true';
    }
    open.append(key, title);
    open.addEventListener('click', (event) =>
      context.run(context.openTask(task.id, byKeyboard(event))),
    );
    open.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      const handled = event.altKey
        ? nudge(task, event.key)
        : step(task, CARD_KEYS[event.key] ?? event.key);
      if (handled && CARD_KEYS[event.key]) didAction('task-key-used');
      if (handled) event.preventDefault();
    });

    const { priority, due, labelButton } = controls.fieldControls(
      task,
      task.id,
    );
    const fields = document.createElement('div');
    fields.className = 'task-fields task-card-fields';
    // The column shows the status, as in the chosen design (#883).
    fields.append(priority, due, labelButton);
    const marks = controls.treeBadges(task);
    if (marks.length > 0) {
      const tree = document.createElement('div');
      tree.className = 'task-card-tree';
      tree.append(...marks);
      item.append(open, tree, fields);
    } else item.append(open, fields);
    markSelected(context, item, open);
    return item;
  }

  return {
    element: board,
    hint,
    get dragging() {
      return drag.id;
    },
    endStrayDrag: () => drag.endStray(),
    render() {
      const shown = context.layout === 'board';
      hint.hidden = !shown;
      board.hidden = !shown;
      board.classList.toggle('grouped', grouped(context));
      used = new Set();
      if (!shown) {
        prune(used);
        board.replaceChildren();
        return;
      }
      if (grouped(context)) {
        board.replaceChildren(...lanes().map(lane));
      } else {
        const statuses = boardStatuses(context);
        const totals = new Map<string, number>();
        for (const t of scoped(context)) {
          const key = columnKeyOf(t, statuses);
          totals.set(key, (totals.get(key) ?? 0) + 1);
        }
        const shownHere = shownColumns(context);
        const parts = statuses.map((s) =>
          fill(s, shownHere[s.id] ?? [], totals.get(s.id) ?? 0),
        );
        // Columns already in place stay put, with their measured heights and
        // the scroll position.
        const same =
          board.children.length === parts.length &&
          parts.every((part, at) => board.children[at] === part);
        if (!same) board.replaceChildren(...parts);
      }
      prune(used);
    },
    reveal(id) {
      if (board.hidden) return false;
      return [...columns.values()].some(
        ({ cards }) => cards.reveal(id) !== undefined,
      );
    },
  };
}
