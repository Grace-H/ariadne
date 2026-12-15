import { todayLists, type Task } from '@ariadne/contracts';
import { button, el, keepingFocus } from '../dom.ts';
import { createEmptyState } from '../empty-state.ts';
import { holdWhilePressed } from '../press-guard.ts';
import {
  createTodayChanges,
  type TodayChangesOptions,
  type TodayUndo,
} from './today-changes.ts';
import { createTodayDrag } from './today-drag.ts';
import {
  fromYesterday,
  createTodayList,
  type TodayRowActions,
} from './today-rows.ts';

export interface TodaySectionOptions extends Omit<
  TodayChangesOptions,
  'redraw'
> {
  /** False until tasks have loaded once, so Today doesn't claim it is empty. */
  ready(): boolean;
  openTask(id: string): void;
  /** Opens the task view, where tasks are chosen for Today. */
  openTasks(): void;
  /** The section's own class, beside `today`, such as `home-section`. */
  className: string;
}

export interface TodaySection {
  readonly element: HTMLElement;
  /** Draws again, if what it shows changed and nothing holds it back. */
  render(): void;
}

const EMPTY =
  'Nothing planned for today. Press Ctrl+T on a task, or drag it onto Today in the sidebar.';
/** How long Undo stays after a change, unless it has focus. */
const UNDO_MS = 10_000;

/** The line that offers to take the last change back. */
function createUndoLine(onUndo: () => void) {
  const element = el('p', { className: 'today-undo', hidden: true });
  element.setAttribute('role', 'status');
  let undo: TodayUndo | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function offer(next: TodayUndo | undefined): void {
    undo = next;
    clearTimeout(timer);
    element.hidden = !next;
    if (!next) return;
    const take = button('Undo', onUndo, { className: 'small' });
    take.setAttribute('aria-keyshortcuts', 'Control+Z');
    element.replaceChildren(next.text, ' ', take);
    timer = setTimeout(() => {
      if (!element.contains(document.activeElement)) offer(undefined);
    }, UNDO_MS);
  }
  return {
    element,
    offer,
    /** Takes the change that can be undone, if any, and stops offering it. */
    take(): TodayUndo | undefined {
      const taken = undo;
      offer(undefined);
      return taken;
    },
    focus: () => element.querySelector('button')?.focus(),
  };
}

function focusedTask(): string | undefined {
  return document.activeElement?.closest<HTMLElement>('.today-item')?.dataset
    .id;
}

/**
 * The task to focus once `leaving` go: the next staying one in `tasks`, the
 * whole order (it may be outside the drawn rows), else the previous one.
 * Nothing when the focused task is not in `tasks`.
 */
function neighbour(
  tasks: readonly Task[],
  leaving: readonly string[],
): string | undefined {
  const id = focusedTask();
  if (!id) return undefined;
  const index = tasks.findIndex((task) => task.id === id);
  if (index === -1) return undefined;
  const stays = (task: Task) => !leaving.includes(task.id);
  return (
    tasks.slice(index + 1).find(stays) ?? tasks.slice(0, index).findLast(stays)
  )?.id;
}

/** Order already captures each task's day and place. Today words the due dates. */
function listKey(lists: ReturnType<typeof todayLists>, today: string): string {
  return JSON.stringify([
    today,
    ...[lists.planned, lists.fromYesterday].map((list) =>
      list.map((t) => [t.id, t.key, t.title, t.status, t.dueDate]),
    ),
  ]);
}

/**
 * Today on Home and today's note: the tasks chosen for today, in the user's
 * order, to tick, reorder (by drag, or Alt+↑ ↓) and take out, then the
 * unfinished ones from earlier days under From yesterday, to keep or clear
 * in one click. A change shows at once and offers Undo in place. Its two
 * virtual lists listen to scrolls and resizes for as long as the window
 * lives, as the view that holds the section does (one per window).
 */
export function createTodaySection(options: TodaySectionOptions): TodaySection {
  const heading = el('h2', { textContent: 'Today' });
  const body = el('div', { className: 'today-body' });
  const undoLine = createUndoLine(() => void runUndo());
  const element = el(
    'section',
    { className: `today ${options.className}` },
    heading,
    body,
    undoLine.element,
  );
  let drawn: string | undefined;
  const changes = createTodayChanges({ ...options, redraw: render });
  const guard = holdWhilePressed(body, render);
  const drag = createTodayDrag(body, {
    move: (id, index, planned) => changes.move(id, index, planned),
    ended: render,
  });
  const actions: TodayRowActions = {
    openTask: (id) => options.openTask(id),
    // One from yesterday leaves the list once done.
    finish: (task, done) =>
      task.today && task.today.day < options.today() && done
        ? leaving([task.id], () => changes.finish(task, done))
        : changes.finish(task, done),
    set: (ids, on) => void set(ids, on),
    move: (id, index, planned) => changes.move(id, index, planned),
  };

  const plannedList = createTodayList(actions, drag);
  plannedList.container.setAttribute('aria-label', 'Today');
  const earlierList = createTodayList(actions);
  let order: Task[] = [];

  function reveal(id: string) {
    return plannedList.reveal(id) ?? earlierList.reveal(id);
  }

  function focusHeading(): void {
    heading.tabIndex = -1;
    // A long list stays where it is scrolled to, as the change shows there.
    heading.focus({ preventScroll: true });
  }

  async function runUndo(): Promise<void> {
    const undo = undoLine.take();
    if (!undo) return;
    focusHeading();
    await undo.run().catch(options.onError);
  }

  /**
   * Runs `change`, which takes the rows of `ids` away at once. Focus on one
   * of them goes to the next row, else the heading.
   */
  function leaving<T>(ids: readonly string[], change: () => T): T {
    const hadFocus = element.contains(document.activeElement);
    const next = hadFocus ? neighbour(order, ids) : undefined;
    const result = change();
    if (hadFocus && !element.contains(document.activeElement)) {
      const target =
        next && reveal(next)?.querySelector<HTMLElement>('.today-open');
      if (target) target.focus();
      else focusHeading();
    }
    return result;
  }

  /**
   * Takes `ids` in or out of Today, moving focus as `leaving` does, and on
   * to Undo once it shows.
   */
  async function set(ids: readonly string[], on: boolean): Promise<void> {
    const taken = await leaving(ids, () => changes.set(ids, on));
    if (!taken) return;
    undoLine.offer(taken);
    if (document.activeElement === heading) undoLine.focus();
  }

  function draw(planned: Task[], earlier: Task[], today: string): void {
    const focused = body.contains(document.activeElement)
      ? focusedTask()
      : undefined;
    order = [...planned, ...earlier];
    const parts: HTMLElement[] = [];
    if (planned.length > 0) {
      parts.push(plannedList.container);
    } else {
      const empty = createEmptyState({
        compact: true,
        text: EMPTY,
        action: { label: 'Open tasks', run: () => options.openTasks() },
      });
      parts.push(empty.element);
    }
    if (earlier.length > 0)
      parts.push(
        fromYesterday(earlier, {
          actions,
          list: earlierList.container,
          id: `${options.className}-yesterday`,
        }),
      );
    body.replaceChildren(...parts);
    plannedList.show(planned, today);
    earlierList.show(earlier, today);
    // A move can put the focused task outside the new window of rows.
    if (focused && !body.querySelector(`[data-id="${CSS.escape(focused)}"]`))
      reveal(focused);
  }

  function render(): void {
    if (drag.id || guard.held()) return;
    if (!options.ready()) {
      if (drawn === 'loading') return;
      drawn = 'loading';
      body.replaceChildren(
        el('p', { className: 'hint', textContent: 'Loading…' }),
      );
      return;
    }
    const today = options.today();
    const lists = todayLists(changes.shown(), today);
    const key = listKey(lists, today);
    if (key === drawn) return;
    drawn = key;
    keepingFocus(element, () =>
      draw(lists.planned, lists.fromYesterday, today),
    );
  }

  element.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'z' || event.shiftKey) return;
    if (!(event.ctrlKey || event.metaKey) || undoLine.element.hidden) return;
    event.preventDefault();
    void runUndo();
  });

  return { element, render };
}
