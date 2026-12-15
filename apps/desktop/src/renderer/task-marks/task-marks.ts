/**
 * How a task's status and priority look everywhere tasks show (#925): a
 * status circle (grey to do, amber doing, indigo done) and priority bars,
 * each beside its word, and a status group's heading with its icon, name,
 * count and a + that adds a task there. The list, board, table, the open
 * task, Today, Upcoming and the tasks block in pages all draw them here.
 */
import {
  DEFAULT_STATUSES,
  TASK_PRIORITIES,
  type ProjectTaskStatus,
  type TaskStatus,
} from '@ariadne/contracts';
import { el } from '../dom.ts';
import { icon, iconButton } from '../icons.ts';
import type { PickerChoice } from '../picker/choices.ts';
import { createPicker, type Picker } from '../picker/picker.ts';
import { dueText, PRIORITY_LABELS } from '../tasks/task-fields.ts';
import {
  asStatus,
  columnKeyOf,
  KIND_ICONS,
  moveTo,
  type StatusLike,
} from '../task-statuses/statuses.ts';
import { PRIORITY_ICONS } from './mark-icons.ts';

/** The statuses as a picker's choices, each with its icon. */
function statusChoices(
  statuses: readonly ProjectTaskStatus[] = DEFAULT_STATUSES,
): PickerChoice[] {
  return statuses.map((status) => ({
    value: status.id,
    text: status.name,
    icon: KIND_ICONS[status.kind],
    color: status.projectId === null ? undefined : status.color,
  }));
}

/** `statuses` as picker choices; the picker's `setChoices` takes them. */
export { statusChoices };

/** The priorities as a picker's choices, each with its bars. */
export function priorityChoices(): PickerChoice[] {
  return TASK_PRIORITIES.map((value) => ({
    value,
    text: PRIORITY_LABELS[value],
    icon: PRIORITY_ICONS[value],
  }));
}

/**
 * A status's icon, in its colour; decoration, its word says it. A status a
 * project set takes its own colour; the built-in ones their state's.
 */
export function statusIcon(status: StatusLike): SVGSVGElement {
  const shown = asStatus(status);
  const glyph = icon(KIND_ICONS[shown.kind]);
  glyph.classList.add('task-status-icon');
  if (shown.projectId !== null) glyph.dataset.color = shown.color;
  return glyph;
}

/** A menu of the statuses with their icons, with `className` after `picker`. */
export function statusPicker(
  className: string,
  statuses?: readonly ProjectTaskStatus[],
): Picker {
  return createPicker({ className, choices: statusChoices(statuses) });
}

/**
 * The status circle at the start of a task's row: a press opens the status
 * menu, Space finishes the task or opens it again, and letters go on to
 * the view's own keys (J, K, S…). Its name says the task and its status.
 * `statuses` are those of the task's project; `move` is told the stage and,
 * for a status the project set, its id.
 */
export function statusMark(
  task: {
    key: string;
    status: TaskStatus;
    statusId?: string | undefined;
  },
  move: (status: TaskStatus, statusId?: string) => void,
  statuses: readonly ProjectTaskStatus[] = DEFAULT_STATUSES,
): Picker {
  const current = columnKeyOf(task, statuses);
  const mark: Picker = createPicker({
    className: 'task-status-mark',
    choices: statusChoices(statuses),
    value: current,
    iconOnly: true,
    letters: false,
    onSpace: () => move(task.status === 'done' ? 'todo' : 'done'),
  });
  mark.setAttribute('aria-label', `${task.key} status`);
  mark.setAttribute('aria-keyshortcuts', 'Space');
  const nameOf = (id: string) => statuses.find((s) => s.id === id)?.name ?? id;
  const describe = () => {
    const done = task.status === 'done';
    mark.title = `${nameOf(mark.value)}: change status (Space ${
      done ? 'reopens' : 'finishes'
    } it)`;
  };
  describe();
  mark.addEventListener('change', () => {
    describe();
    const chosen = statuses.find((s) => s.id === mark.value);
    if (chosen) {
      const to = moveTo(chosen);
      move(to.status, to.statusId);
    }
  });
  return mark;
}

/**
 * The status circle where a task can only be finished or opened again
 * (Today, Upcoming, a tasks block): a press or Space toggles it, named
 * Finish or Reopen as the done box it replaces was.
 */
export function statusToggle(
  task: { key: string; status: TaskStatus },
  finish: (done: boolean) => void,
): HTMLButtonElement {
  const done = task.status === 'done';
  const toggle = el('button', {
    type: 'button',
    className: 'task-status-toggle',
  });
  toggle.dataset.status = task.status;
  toggle.append(statusIcon(task.status));
  toggle.setAttribute(
    'aria-label',
    `${done ? 'Reopen' : 'Finish'} ${task.key}`,
  );
  toggle.title = `${asStatus(task.status).name}: ${done ? 'reopen' : 'finish'} it`;
  toggle.addEventListener('click', () => finish(!done));
  return toggle;
}

/** A status group's heading and its +, in a list section or board column. */
export interface StatusHead {
  readonly element: HTMLElement;
  /** Shows how many tasks the group has (`4`, or `2 of 4` when filtered). */
  setCount(count: string): void;
}

/**
 * The head of a status group: the status icon, its name and count in the
 * heading `title`, and a + that adds a task with that status (`add`).
 */
export function statusHead(
  status: StatusLike,
  title: HTMLElement,
  add?: () => void,
): StatusHead {
  const shown = asStatus(status);
  const count = el('span', { className: 'task-group-count' });
  title.classList.add('task-group-title');
  title.replaceChildren(
    statusIcon(shown),
    el('span', { textContent: shown.name }),
    ' ',
    count,
  );
  const element = el('div', { className: 'task-group-head' }, title);
  if (add) {
    const plus = iconButton('plus', `Add a task to ${shown.name}`);
    plus.classList.add('task-group-add');
    plus.dataset.focusKey = `add:${title.id}`;
    plus.addEventListener('click', () => add());
    element.append(plus);
  }
  return {
    element,
    setCount(text) {
      count.textContent = text;
    },
  };
}

/**
 * A due date as a quiet pill with a calendar icon (`16 Dec`, `Tomorrow`),
 * in danger once it has passed; `className` is the view's own.
 */
export function duePill(
  due: string,
  today: string,
  className: string,
): HTMLElement {
  const pill = el('span', { className: `task-due-pill ${className}` });
  pill.append(
    icon('calendar'),
    el('span', { className: 'visually-hidden', textContent: 'Due ' }),
    dueText(due, today),
  );
  if (due < today) pill.dataset.overdue = 'true';
  return pill;
}
