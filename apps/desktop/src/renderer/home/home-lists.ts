import type {
  RecentItem,
  RecentTarget,
  ShortcutTarget,
  Task,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { createEmptyState } from '../empty-state.ts';
import { markKind, untitledItem } from '../item-kinds.ts';
import { duePill, statusIcon } from '../task-marks/task-marks.ts';
import { STATUS_LABELS } from '../tasks/task-moves.ts';

/** Most overdue tasks Home lists; the rest are behind its All overdue link. */
export const HOME_OVERDUE = 10;

/** Most items Jump back in lists. */
const HOME_RECENT = 8;

/** The heading of Home's list of what was opened lately. */
const JUMP_BACK_IN = 'Jump back in';

/**
 * What Jump back in lists, latest first: the pages, tasks, conversations,
 * mail and runs opened lately (Recent, which the sidebar no longer shows).
 */
export function recentItems(recent: readonly RecentItem[]): RecentItem[] {
  return recent.slice(0, HOME_RECENT);
}

/** A section of Home: an upper-case label and what it holds. */
export function homeSection(
  title: string,
  ...children: HTMLElement[]
): HTMLElement {
  return el(
    'section',
    { className: 'home-section' },
    el('h2', { textContent: title }),
    ...children,
  );
}

const hint = (text: string) =>
  el('p', { className: 'hint', textContent: text });

/** A row of a list: what opens, what it shows, and how its button looks after. */
interface ListItem {
  focusKey: string;
  open(): void;
  parts: Element[];
  /** Finishes the row's button, such as marking its kind. */
  finish?(item: HTMLButtonElement): void;
}

/** A list of rows that open something; `focusKey` finds a row after a redraw. */
function itemList(
  className: string,
  label: string,
  items: ListItem[],
): HTMLUListElement {
  const list = el(
    'ul',
    { className },
    ...items.map(({ focusKey, open, parts, finish }) => {
      const item = button('', open, { className: 'home-item' });
      item.dataset.focusKey = focusKey;
      item.append(...parts);
      finish?.(item);
      return el('li', {}, item);
    }),
  );
  list.setAttribute('aria-label', label);
  return list;
}

/**
 * After a redraw that took away the focused task row (ticked off, or past
 * the cap), puts focus on the next row or the All overdue link, never the page.
 */
export function stayInTasks(area: HTMLElement): void {
  if (area.contains(document.activeElement)) return;
  area.querySelector<HTMLElement>('.home-all-overdue, .home-item')?.focus();
}

/** The link under a capped Overdue list; `focusKey` finds it after a redraw. */
function allOverdue(count: number, openTasks: () => void): HTMLButtonElement {
  const link = button(`All overdue (${count})`, openTasks, {
    className: 'quiet small home-all-overdue',
  });
  link.dataset.focusKey = 'overdue:all';
  return link;
}

function taskList(
  label: 'Overdue' | 'Due today',
  tasks: readonly Task[],
  { open, today }: Pick<TaskSectionsOptions, 'open' | 'today'>,
): HTMLUListElement {
  // Every overdue task is late by a different amount; today's are all due today.
  const showDue = label === 'Overdue';
  return itemList(
    'home-tasks',
    label,
    tasks.map((task) => ({
      focusKey: `task:${task.id}`,
      open: () => open({ kind: 'task', id: task.id }),
      parts: [
        statusIcon(task.status),
        el('span', {
          className: 'visually-hidden',
          textContent: `${STATUS_LABELS[task.status]}, `,
        }),
        el('span', { className: 'task-key', textContent: task.key }),
        el('span', {
          className: 'home-task-title',
          textContent: task.title || 'Untitled task',
        }),
        ...(showDue && task.dueDate
          ? [duePill(task.dueDate, today, 'home-due')]
          : []),
      ],
    })),
  );
}

export interface TaskSectionsOptions {
  /** Open tasks due before today, oldest first, and due today. */
  overdue: readonly Task[];
  due: readonly Task[];
  /** False until tasks have loaded once, so Home doesn't claim there are none. */
  ready: boolean;
  /** Today, `YYYY-MM-DD`, which due dates are told from. */
  today: string;
  open(target: ShortcutTarget): void;
  openTasks(): void;
}

/** Overdue (when there are any) and Due today, or one empty state for both. */
export function taskSections({
  overdue,
  due,
  ready,
  open,
  today,
  openTasks,
}: TaskSectionsOptions): HTMLElement[] {
  if (!ready) return [homeSection('Due today', hint('Loading…'))];
  if (overdue.length + due.length === 0) {
    const empty = createEmptyState({
      compact: true,
      text: 'Nothing due today. Tasks show up here on the day they are due.',
      action: { label: 'Open tasks', run: openTasks },
    });
    return [homeSection('Due today', empty.element)];
  }
  const sections: HTMLElement[] = [];
  if (overdue.length > 0) {
    sections.push(
      homeSection(
        'Overdue',
        taskList('Overdue', overdue.slice(0, HOME_OVERDUE), { open, today }),
        ...(overdue.length > HOME_OVERDUE
          ? [allOverdue(overdue.length, openTasks)]
          : []),
      ),
    );
  }
  sections.push(
    homeSection(
      'Due today',
      due.length > 0
        ? taskList('Due today', due, { open, today })
        : hint('Nothing due today.'),
    ),
  );
  return sections;
}

/**
 * Jump back in: what was opened lately, or an empty state saying what goes
 * here. Waits with Loading… while Recent has not arrived yet.
 */
export function recentSection(
  recent: readonly RecentItem[] | undefined,
  open: (target: RecentTarget) => void,
): HTMLElement {
  if (!recent) return homeSection(JUMP_BACK_IN, hint('Loading…'));
  const items = recentItems(recent);
  if (items.length === 0) {
    const empty = createEmptyState({
      compact: true,
      text: 'Pages, tasks, mail and runs you open show up here.',
    });
    return homeSection(JUMP_BACK_IN, empty.element);
  }
  return homeSection(
    JUMP_BACK_IN,
    itemList(
      'home-recent',
      JUMP_BACK_IN,
      items.map((item) => ({
        focusKey: `${item.kind}:${item.id}`,
        // The host gives each kind its own form of id.
        open: () => open({ kind: item.kind, id: item.id }),
        parts: [
          ...(item.key
            ? [
                el('span', {
                  className: 'task-key',
                  textContent: `${item.key} `,
                }),
              ]
            : []),
          el('span', {
            className: 'home-task-title',
            textContent: item.title || untitledItem(item.kind),
          }),
        ],
        finish: (row) => markKind(row, item.kind),
      })),
    ),
  );
}
