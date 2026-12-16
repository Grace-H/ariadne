import {
  DEFAULT_VIEW_SETTINGS,
  type DatabaseRow,
  type Property,
  type PropertyValue,
  type Task,
} from '@ariadne/contracts';
import { canDateBy, canReschedule } from '@ariadne/database';
import {
  changedDate,
  datedItems,
  dateProperty,
  type DateChange,
} from '../../databases/date-parts.ts';
import type { DatedItem } from '../../date-views/dated-item.ts';
import { el } from '../../dom.ts';
import { latestAnswerPer } from '../../latest-answer.ts';
import type { ShowNotice } from '../../notice.ts';
import type { createPicker } from '../../picker/picker.ts';
import { createTaskDues, type TaskDues } from '../../task-dates/task-dues.ts';
import { carryTask } from '../../today/today-row.ts';
import {
  isTaskColumn,
  tableContent,
  type TableContent,
} from '../task-columns.ts';
import { isOverdue } from '../task-fields.ts';
import type { TasksContext } from '../tasks-context.ts';

/** Task-specific values, marks and writes behind the shared date views. */
export class TaskDates {
  items: DatedItem[] = [];
  #context: TasksContext;
  #dues: TaskDues;
  #notify: ShowNotice | undefined;
  #content: TableContent | undefined;
  #property: Property | undefined;
  #pending = new Map<string, Map<string, PropertyValue | null>>();
  #sends = latestAnswerPer<string>();
  constructor(context: TasksContext, notify?: ShowNotice) {
    this.#context = context;
    this.#notify = notify;
    this.#dues = calendarDues(context, notify);
  }
  clear() {
    this.items = [];
    this.#content = undefined;
    this.#property = undefined;
  }
  get movable() {
    return (
      !this.#context.offline &&
      this.#property !== undefined &&
      canReschedule(this.#property.type)
    );
  }
  read(picker: ReturnType<typeof createPicker>) {
    const context = this.#context;
    const content =
      this.#pending.size || !context.drawing
        ? tableContent(context, this.#pending)
        : (context.drawing.result ??= tableContent(context));
    this.#content = content;
    const { byId, properties, rows } = content;
    // Due is always the first built-in Date, including after a property is deleted.
    const property = dateProperty(
      context.dates ?? DEFAULT_VIEW_SETTINGS,
      properties,
    )!;
    this.#property = property;
    picker.setChoices(
      properties
        .filter((p) => canDateBy(p.type))
        .map((p) => ({ value: p.id, text: p.name })),
    );
    picker.value = property.id;
    // A project property cannot be assigned to another project's tasks.
    const applicable = isTaskColumn(property.id)
      ? rows
      : rows.filter((r) => byId.get(r.id)?.projectId === property.databaseId);
    const items: DatedItem[] =
      property.id === 'due'
        ? applicable.map(({ id, title }) => {
            const due = this.#dues.dueOf(byId.get(id)!);
            return {
              id,
              title: title || 'Untitled',
              start: due,
              end: due,
              icon: '',
            };
          })
        : datedItems(applicable, property, () => '');
    for (const item of items) {
      const task = byId.get(item.id)!;

      item.title = context.typing.get(item.id) ?? item.title;
      item.stamp = task.key + '|' + task.status + '|' + property.id;
    }
    this.items = items;
    return { items, property };
  }
  decorate(item: DatedItem, row: HTMLElement, open: HTMLElement) {
    const task = this.#content?.byId.get(item.id);
    if (!task) return;
    const overdue =
      this.#property?.id === 'due' &&
      isOverdue({ ...task, dueDate: item.start }, this.#context.today());
    row.dataset.status = task.status;
    if (overdue) row.dataset.overdue = '';
    open.prepend(el('span', { className: 'task-key', textContent: task.key }));
    open.title = task.key + ' ' + open.title;
    if (overdue || task.status === 'done')
      open.append(
        el('span', {
          className: 'visually-hidden',
          textContent: overdue ? ', overdue' : ', done',
        }),
      );
    open.addEventListener('dragstart', (e) => carryTask(e, task));
    if (row.classList.contains('db-date-item')) {
      row.classList.add('calendar-task');
      open.classList.add('calendar-task-open');
      open
        .querySelector('.db-date-title')
        ?.classList.add('calendar-task-title');
      row.querySelector('.date-picker')?.classList.add('task-due');
    }
  }
  change(id: string, edit: DateChange) {
    const task = this.#content?.byId.get(id);
    const property = this.#property;
    if (!this.movable || !task || !property) return;
    if (property.id === 'due') {
      if (edit.kind === 'resize') return;
      const day = edit.kind === 'move' ? edit.day : null;
      this.#dues.move(task, day);
      return day;
    }
    const row = this.#content?.rows.find((r) => r.id === id);
    if (!row || task.projectId !== property.databaseId) return;
    return this.#changeProperty(task, row, property, edit);
  }
  #changeProperty(
    task: Task,
    row: DatabaseRow,
    property: Property,
    edit: DateChange,
  ) {
    const changed = changedDate(row, property, edit);
    if (!changed) return;
    const before = row.values[property.id] ?? null;
    const send = (value: PropertyValue | null) => {
      const sent = this.#sends.ask(task.id + '|' + property.id);
      const pending =
        this.#pending.get(task.id) ?? new Map<string, PropertyValue | null>();
      pending.set(property.id, value);
      this.#pending.set(task.id, pending);
      this.#context.setFields(
        task,
        { fieldValues: { [property.id]: value } },
        () => {
          if (sent.stale()) return;
          pending.delete(property.id);
          if (!pending.size) this.#pending.delete(task.id);
        },
        sent,
      );
      this.#context.render();
    };
    send(changed.value);
    if (this.#notify)
      this.#notify(changed.words, {
        name: 'Undo moving ' + task.key,
        label: 'Undo',
        run: () => send(before),
      });
    else this.#context.announce(changed.words);
    return changed.value?.start.slice(0, 10) ?? null;
  }
}
/**
 * The calendar's due dates on their way, sent through the view's own field
 * changes. Undo shows in the notice bar when there is one.
 */
function calendarDues(context: TasksContext, notify?: ShowNotice): TaskDues {
  return createTaskDues({
    save: (task, due, sent) =>
      new Promise((onDone) =>
        context.setFields(task, { dueDate: due }, onDone, sent),
      ),
    // `sendFields` reports a refusal and lists the tasks again itself, so
    // this save always resolves and the store never reloads for it.
    reload: () => context.refresh(),
    // The notice bar speaks too: say it once.
    tell: (text, undo) =>
      notify ? notify(text, undo) : context.announce(text),
    onError: context.onError,
    changed: () => context.render(),
  });
}
