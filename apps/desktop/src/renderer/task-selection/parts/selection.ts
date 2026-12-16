import {
  DEFAULT_STATUSES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  stageOf,
  type BulkTaskChange,
  type Project,
  type ProjectTaskStatus,
  type TaskLabel,
  type TaskStatus,
} from '@ariadne/contracts';
import type { PickerChoice } from '../../picker/choices.ts';
import { PRIORITY_LABELS } from '../../tasks/task-fields.ts';
import { KIND_ICONS } from '../../task-statuses/statuses.ts';
import { PRIORITY_ICONS } from '../../task-marks/mark-icons.ts';

/** The tasks selected, and the one a Shift-click counts from. */
export interface Selected {
  ids: ReadonlySet<string>;
  anchor: string | undefined;
}

export const NOTHING: Selected = { ids: new Set(), anchor: undefined };

/** How a click was made: Ctrl (Cmd on macOS) toggles, Shift adds a range. */
export interface ClickKeys {
  toggle: boolean;
  range: boolean;
}

/**
 * The selection after a click on task `id`, with `order` the tasks as the
 * layout shows them. Ctrl toggles one task; Shift adds every task from the
 * last one clicked to this one; Shift with nothing to count from, or from a
 * task no longer shown, toggles like Ctrl.
 */
export function clicked(
  selected: Selected,
  order: readonly string[],
  id: string,
  keys: ClickKeys,
): Selected {
  const from = selected.anchor ? order.indexOf(selected.anchor) : -1;
  const to = order.indexOf(id);
  if (keys.range && from >= 0 && to >= 0) {
    const ids = new Set(selected.ids);
    const [start, end] = from < to ? [from, to] : [to, from];
    for (const task of order.slice(start, end + 1)) ids.add(task);
    return { ids, anchor: selected.anchor };
  }
  const ids = new Set(selected.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}

/** Only the tasks still shown stay selected. */
export function kept(selected: Selected, order: readonly string[]): Selected {
  const shown = new Set(order);
  const ids = new Set([...selected.ids].filter((id) => shown.has(id)));
  if (ids.size === selected.ids.size) return selected;
  return {
    ids,
    anchor:
      selected.anchor && shown.has(selected.anchor)
        ? selected.anchor
        : undefined,
  };
}

/** `1 task` or `3 tasks`. */
export const tasksWord = (count: number): string =>
  `${count} ${count === 1 ? 'task' : 'tasks'}`;

/**
 * A status's value in a picker: `status:<stage>`, and for one a project
 * set `status:<stage>:<id>`, so a parser needs no list of statuses.
 */
export function statusValue(status: ProjectTaskStatus): string {
  const stage = stageOf(status.kind);
  return status.projectId === null
    ? `status:${stage}`
    : `status:${stage}:${status.id}`;
}

/** The pickers' first choice, which names the field and changes nothing. */
const heading = (text: string): PickerChoice => ({ value: '', text });

/**
 * The choices each picker on the bar offers, as `<field>:<value>` so one
 * parser reads them all (`changeOf`).
 */
export function bulkChoices({
  labels,
  projects,
  statuses = DEFAULT_STATUSES,
}: {
  labels: readonly TaskLabel[];
  projects: readonly Project[];
  /** The statuses to offer: the project shown's, else the built-in three. */
  statuses?: readonly ProjectTaskStatus[];
}): Record<
  'status' | 'priority' | 'today' | 'project' | 'label',
  PickerChoice[]
> {
  return {
    status: [
      heading('Status'),
      ...statuses.map((s) => ({
        value: statusValue(s),
        text: s.name,
        icon: KIND_ICONS[s.kind],
        ...(s.projectId !== null && { color: s.color }),
      })),
    ],
    priority: [
      heading('Priority'),
      ...[...TASK_PRIORITIES].reverse().map((p) => ({
        value: `priority:${p}`,
        text: PRIORITY_LABELS[p],
        icon: PRIORITY_ICONS[p],
      })),
    ],
    today: [
      heading('Today'),
      { value: 'today:on', text: 'Add to Today' },
      { value: 'today:off', text: 'Remove from Today' },
    ],
    project: [
      heading('Project'),
      { value: 'project:', text: 'No project' },
      ...projects.map((p) => ({
        value: `project:${p.id}`,
        text: `${p.icon ? `${p.icon} ` : ''}${p.name}`,
      })),
    ],
    label: [
      heading('Labels'),
      ...labels.map((l) => ({
        value: `label+:${l.id}`,
        text: l.name,
        group: 'Add',
      })),
      ...labels.map((l) => ({
        value: `label-:${l.id}`,
        text: l.name,
        group: 'Take off',
      })),
    ],
  };
}

/** The change a picked choice (`bulkChoices`) asks for, if it is one. */
export function changeOf(
  value: string,
  today: string,
): BulkTaskChange | undefined {
  const at = value.indexOf(':');
  const kind = value.slice(0, at);
  const rest = value.slice(at + 1);
  switch (kind) {
    case 'status': {
      const [stage = '', statusId] = rest.split(':');
      const status = TASK_STATUSES.find((s) => s === stage);
      return (
        status && {
          field: 'status' as const,
          status,
          ...(statusId ? { statusId } : {}),
        }
      );
    }
    case 'priority': {
      const priority = TASK_PRIORITIES.find((p) => p === rest);
      return priority && { field: 'priority', priority };
    }
    case 'project':
      return { field: 'project', projectId: rest || null };
    case 'today':
      return { field: 'today', on: rest === 'on', day: today };
    case 'label+':
    case 'label-':
      return { field: 'label', labelId: rest, on: kind === 'label+' };
    default:
      return undefined;
  }
}

/** What a change did, in words: `Priority set to High on 3 tasks.` */
export function changeWords(
  change: BulkTaskChange,
  count: number,
  names: {
    label(id: string): string;
    project(id: string): string;
    status(change: {
      status: TaskStatus;
      statusId?: string | undefined;
    }): string;
  },
): string {
  const on = `on ${tasksWord(count)}`;
  switch (change.field) {
    case 'status':
      return `${tasksWord(count)} moved to ${names.status(change)}.`;
    case 'property':
      return `Property changed ${on}.`;
    case 'priority':
      return `Priority set to ${PRIORITY_LABELS[change.priority]} ${on}.`;
    case 'dueDate':
      return change.dueDate ? `Due date set ${on}.` : `Due date cleared ${on}.`;
    case 'project':
      return change.projectId
        ? `${tasksWord(count)} moved to ${names.project(change.projectId)}.`
        : `${tasksWord(count)} taken out of their project.`;
    case 'label':
      return change.on
        ? `Label ${names.label(change.labelId)} added ${on}.`
        : `Label ${names.label(change.labelId)} taken off ${tasksWord(count)}.`;
    case 'today':
      return change.on
        ? `${tasksWord(count)} added to Today.`
        : `${tasksWord(count)} removed from Today.`;
  }
}
