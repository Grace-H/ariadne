import { propertyValueText, type Task } from '@ariadne/contracts';
import { shownProperties, valueOf } from '@ariadne/database';
import { iconButton } from '../../icons.ts';
import { statusMark } from '../../task-marks/task-marks.ts';
import { markSelected } from '../../task-selection/task-selection.ts';
import {
  openKeyButton,
  statusesOfTask,
  TASK_KEYS,
  byKeyboard,
} from '../tasks-context.ts';
import { cardProperties } from '../task-groups.ts';
import { cardKeys } from './card-keys.ts';
import type { ListDrops } from './list-drops.ts';
import type { Section, TasksListOptions } from './tasks-list.ts';
import { withWorkedOut } from '../task-columns.ts';
import { el } from '../../dom.ts';

export function taskCards(
  options: TasksListOptions,
  drops: ListDrops,
  firstGroup: Map<string, string>,
) {
  const { context, controls } = options;
  const keys = cardKeys(context, drops.setFields);
  function card(task: Task, section: Section): HTMLLIElement {
    const item = document.createElement('li');
    item.className = 'task-card';
    item.dataset.id = task.id;
    drops.draggable(item, task, section);

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'task-card-open';
    open.dataset.focusKey = `${task.id}:open`;
    if (context.layout === 'board')
      open.setAttribute('aria-describedby', 'task-board-hint');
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
    open.addEventListener('keydown', (event) =>
      keys(event, task, section.group),
    );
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
    if (!section.group.status) {
      const status = statusMark(
        task,
        (to, statusId) => context.move(task.id, to, undefined, { statusId }),
        statusesOfTask(context, task),
      );
      status.dataset.focusKey = task.id + ':status';
      fields.prepend(status);
    }
    markSelected(context, item, open);
    return item;
  }

  function row(task: Task, section: Section): HTMLLIElement {
    const item = document.createElement('li');
    item.className = 'task';
    item.dataset.id = task.id;
    item.dataset.status = task.status;

    const status = statusMark(
      task,
      (to, statusId) => context.move(task.id, to, undefined, { statusId }),
      statusesOfTask(context, task),
    );
    status.dataset.focusKey = `${task.id}:status`;

    const key = openKeyButton(context, task);
    // The key drags the task, to another group or to Today in the sidebar;
    // the title stays selectable.
    drops.draggable(key, task, section);
    const title = controls.titleInput(task);

    const del = iconButton('trash', `Delete ${task.key}`);
    del.dataset.focusKey = `${task.id}:delete`;
    del.addEventListener('click', () => options.remove(task, del));

    const { priority, due, labelButton } = controls.fieldControls(
      task,
      task.id,
    );
    // The title, with the Epic badge, parent and progress under it.
    const main = document.createElement('div');
    main.className = 'task-main';
    main.append(title);
    const marks = controls.treeBadges(task);
    if (marks.length > 0) {
      const tree = document.createElement('div');
      tree.className = 'task-tree';
      tree.append(...marks);
      main.append(tree);
    }
    // The controls wrap as one group under the title in a narrow window.
    const fields = document.createElement('div');
    fields.className = 'task-row-fields';
    fields.append(labelButton, priority, due, del);
    item.append(status, key, main, fields);
    markSelected(context, item, key);
    return item;
  }
  return (task: Task, section: Section) => {
    const item =
      context.layout === 'list' ? row(task, section) : card(task, section);
    drawProperties(item, task, context);
    // A copy in a later label group gets keys of its own, so a redraw puts
    // the keyboard back on the copy it was on, not on the first one.
    const first = firstGroup.get(task.id);
    if (first !== undefined && first !== section.group.key) {
      for (const control of item.querySelectorAll<HTMLElement>(
        '[data-focus-key]',
      )) {
        const at = control.dataset.focusKey!.indexOf(':');
        const own = control.dataset.focusKey!;
        control.dataset.focusKey = `${own.slice(0, at)}~${section.group.key}${own.slice(at)}`;
      }
    }
    return item;
  };
}

function drawProperties(
  item: HTMLElement,
  task: Task,
  context: TasksListOptions['context'],
) {
  if (!context.properties.length) return;
  const properties = shownProperties(cardProperties(context), context.table);
  if (properties.length) {
    const source = withWorkedOut(
      {
        id: task.id,
        title: task.title,
        createdAt: task.createdAt,
        updatedAt: task.updatedAt,
        createdBy: 'user',
        editedBy: 'user',
        values: task.fieldValues,
      },
      context.worked,
    );
    const values = el('div', { className: 'task-card-properties' });
    for (const p of properties) {
      if (task.projectId !== p.databaseId) continue;
      const text = propertyValueText(p, valueOf(source, p));
      if (text)
        values.append(el('span', { textContent: p.name + ' · ' + text }));
    }
    if (values.childElementCount)
      (item.querySelector('.task-main') ?? item).append(values);
  }
}
