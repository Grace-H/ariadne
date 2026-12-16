import type { Task, ProjectTaskStatus } from '@ariadne/contracts';
import { ordered } from '../task-columns.ts';
import {
  columnKeyOf,
  moveTo,
  tasksInStatus,
} from '../../task-statuses/statuses.ts';
import {
  boardStatuses,
  laneFor,
  grouped,
  type TaskFieldChange,
  type TasksContext,
} from '../tasks-context.ts';
import { foldedGroups } from '../folded-groups.ts';
import {
  listGroups,
  lanesOf,
  listOrder,
  shownGroups,
  type ListGroup,
} from '../task-groups.ts';

import { didAction } from '../../tips/actions.ts';
/** J and K move between cards as Down and Up do (#818). */
const CARD_KEYS: Partial<Record<string, string>> = {
  j: 'ArrowDown',
  J: 'ArrowDown',
  k: 'ArrowUp',
  K: 'ArrowUp',
};

function shownColumns(
  context: TasksContext,
  lane?: string,
): Record<string, Task[]> {
  const lanes = lane ? lanesOf(context.tasks) : undefined;
  const folded = foldedGroups(context);
  return Object.fromEntries(
    listGroups(context)
      .filter((g) => !folded.has(g.key))
      .map((group) => [
        group.key,
        lanes
          ? group.tasks.filter(
              (t) => t.kind !== 'epic' && lanes.get(t.id) === lane,
            )
          : group.tasks,
      ]),
  );
}

export function cardKeys(
  context: TasksContext,
  /** Changes a task's fields as a drop does, so Ctrl+Z takes it back. */
  setFields: (task: Task, fields: TaskFieldChange) => void,
) {
  /** Alt+Up or Down: swaps `task` with the card shown next to it. */
  function swapWithNeighbour(
    task: Task,
    current: ProjectTaskStatus,
    { cards, index, down }: { cards: Task[]; index: number; down: boolean },
  ): { target: ProjectTaskStatus; to: number } | boolean {
    if (ordered(context)) {
      context.announce('Clear sorts to reorder cards.');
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
    const direction =
      key === 'ArrowRight'
        ? statuses.slice(column + 1)
        : statuses.slice(0, column).reverse();
    const target = direction.find((s) => Object.hasOwn(shown, s.id));
    if (!target) return true;
    if (ordered(context)) return { target, to: undefined };
    // Beside the card at the same height in the next column.
    const beside = (shown[target.id] ?? [])[index];
    const there = tasksInStatus(context.tasks, target);
    return { target, to: beside ? there.indexOf(beside) : there.length };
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

  return (event: KeyboardEvent, task: Task, group: ListGroup) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    const key = CARD_KEYS[event.key] ?? event.key;
    const status =
      context.layout === 'board' &&
      (grouped(context) || context.filters.listGroup === 'status');
    const handled = status
      ? event.altKey
        ? nudge(task, key)
        : step(task, key)
      : other(context, task, group, {
          key,
          alt: event.altKey,
          setFields,
        });
    if (handled && CARD_KEYS[event.key]) didAction('task-key-used');
    if (handled) event.preventDefault();
  };
}
function other(
  context: TasksContext,
  task: Task,
  group: ListGroup,
  {
    key,
    alt,
    setFields,
  }: {
    key: string;
    alt: boolean;
    setFields: (task: Task, fields: TaskFieldChange) => void;
  },
) {
  const groups = shownGroups(context);
  const delta = key === 'ArrowLeft' ? -1 : 1;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const next = groups[groups.findIndex((g) => g.key === group.key) + delta];
    if (alt) return shiftGroup(context, setFields, { task, group, next });
    if (context.layout === 'board')
      return next?.tasks[0]
        ? context.focusKey(next.tasks[0].id + ':open')
        : false;
  }
  if (alt || !key.startsWith('Arrow')) return false;
  const ids = listOrder(context);
  const target =
    ids[
      ids.indexOf(task.id) + (['ArrowUp', 'ArrowLeft'].includes(key) ? -1 : 1)
    ];
  return !!target && context.focusKey(target + ':open');
}
/** Alt+Left or Right: the group next door takes the task, and the screen
 * reader hears where it went or why it stayed. */
function shiftGroup(
  context: TasksContext,
  setFields: (task: Task, fields: TaskFieldChange) => void,
  {
    task,
    group,
    next,
  }: { task: Task; group: ListGroup; next: ListGroup | undefined },
) {
  if (!next) return true;
  const move = next.moveIn(task, group.key);
  if (!move) {
    context.announce(`${task.key} can't be changed to ${next.name}.`);
    return true;
  }
  if ('fields' in move) setFields(task, move.fields);
  else
    context.move(task.id, move.status, undefined, {
      statusId: move.statusId,
    });
  context.announce(`${task.key} moved to ${next.name}.`);
  return true;
}
