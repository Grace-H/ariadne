import {
  LABEL_COLORS,
  REQUIRED_KINDS,
  STATUS_KIND_LABELS,
  type LabelColor,
  type Project,
  type ProjectTaskStatus,
  type RpcResult,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { labelled } from '../picker/choices.ts';
import { createPicker } from '../picker/picker.ts';
import type { ProjectSettingsContext } from '../project-settings/group.ts';
import { statusIcon } from '../task-marks/task-marks.ts';
import { COLOR_LABELS } from '../tasks/task-fields.ts';

/** What a row of a project's statuses works with. */
export interface RowEnv {
  context: ProjectSettingsContext;
  project: Project;
  /** Every status of the project, in board order. */
  all: readonly ProjectTaskStatus[];
  /** Runs a change of the project's statuses and shows the answer. */
  change<T>(run: () => Promise<T>): Promise<T | undefined>;
  /** The status being removed, with where its tasks go. */
  removing: { id: string; moveTo: string } | undefined;
}

/** A status's place among those of its kind. */
interface Place {
  at: number;
  among: number;
}

/** One status: its icon, name, colour, order buttons and Remove. */
export function statusRow(
  env: RowEnv,
  status: ProjectTaskStatus,
  { at, among }: Place,
): HTMLElement {
  const { context, change } = env;
  const id = status.id;
  const name = el('input', {
    className: 'field',
    type: 'text',
    value: status.name,
    maxLength: 40,
  });
  name.setAttribute('aria-label', `Name of the status ${status.name}`);
  name.dataset['focusKey'] = `statuses:name:${id}`;
  const save = () => {
    const next = name.value.trim();
    if (next === status.name) return;
    if (next === '') {
      name.value = status.name;
      return;
    }
    void change(() =>
      context.api.call('taskStatuses.update', { id, name: next }),
    );
  };
  name.addEventListener('change', save);
  name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') save();
    if (event.key === 'Escape') name.value = status.name;
  });
  const color = createPicker({
    className: 'field small',
    choices: labelled(LABEL_COLORS, COLOR_LABELS),
    value: status.color,
  });
  color.setAttribute('aria-label', `Colour of ${status.name}`);
  color.dataset['focusKey'] = `statuses:color:${id}`;
  color.addEventListener('change', () => {
    void change(() =>
      context.api.call('taskStatuses.update', {
        id,
        color: color.value as LabelColor,
      }),
    );
  });
  const item = el('li', { className: 'status-row' });
  item.append(
    statusIcon(status),
    name,
    color,
    moveButton(env, status, { index: at - 1, way: 'up', disabled: at === 0 }),
    moveButton(env, status, {
      index: at + 1,
      way: 'down',
      disabled: at === among - 1,
    }),
    removeButton(env, status, among === 1),
  );
  if (env.removing?.id === id) item.append(removePanel(env, status));
  return item;
}

/** **Remove**, which asks where the tasks go; off for a kind's last status. */
function removeButton(
  env: RowEnv,
  status: ProjectTaskStatus,
  only: boolean,
): HTMLButtonElement {
  const { context, all } = env;
  const remove = button('Remove', () => {
    const other =
      all.find((s) => s.id !== status.id && s.kind === status.kind) ??
      all.find((s) => s.id !== status.id);
    if (!other) return;
    env.removing = { id: status.id, moveTo: other.id };
    context.redraw();
    context.focus(`statuses:move-to:${status.id}`);
  });
  remove.className = 'quiet small';
  remove.setAttribute('aria-label', `Remove the status ${status.name}`);
  remove.dataset['focusKey'] = `statuses:remove:${status.id}`;
  if (only && REQUIRED_KINDS.includes(status.kind)) {
    remove.disabled = true;
    remove.title = `A project needs at least one ${STATUS_KIND_LABELS[status.kind].toLowerCase()} status.`;
  }
  return remove;
}

function moveButton(
  { context, change }: RowEnv,
  status: ProjectTaskStatus,
  {
    index,
    way,
    disabled,
  }: { index: number; way: 'up' | 'down'; disabled: boolean },
): HTMLButtonElement {
  const b = button(way === 'up' ? '↑' : '↓', () => {
    void change(() =>
      context.api.call('taskStatuses.move', { id: status.id, index }),
    ).then(() => context.focus(`statuses:${way}:${status.id}`));
  });
  b.className = 'icon';
  b.setAttribute('aria-label', `Move ${status.name} ${way}`);
  b.dataset['focusKey'] = `statuses:${way}:${status.id}`;
  b.disabled = disabled;
  return b;
}

/** Asks where the tasks of the status being removed go. */
function removePanel(env: RowEnv, status: ProjectTaskStatus): HTMLElement {
  const { context, change } = env;
  const targets = env.all.filter((s) => s.id !== status.id);
  const where = createPicker({
    className: 'field small',
    choices: targets.map((s) => ({ value: s.id, text: s.name })),
    value: env.removing?.moveTo ?? targets[0]?.id ?? '',
  });
  where.setAttribute('aria-label', `Where the tasks of ${status.name} go`);
  where.dataset['focusKey'] = `statuses:move-to:${status.id}`;
  where.addEventListener('change', () => {
    env.removing = { id: status.id, moveTo: where.value };
  });
  const confirm = button('Remove status', () => {
    const target = where.value;
    env.removing = undefined;
    void change(() =>
      context.api.call('taskStatuses.remove', {
        id: status.id,
        moveTo: target,
      }),
    ).then((done) => {
      context.focus('statuses:add:started');
      if (done) offerUndo(env, status, done);
    });
  });
  confirm.className = 'danger small';
  confirm.dataset['focusKey'] = `statuses:confirm:${status.id}`;
  const cancel = button('Cancel', () => {
    env.removing = undefined;
    context.redraw();
    context.focus(`statuses:remove:${status.id}`);
  });
  cancel.className = 'quiet small';
  return el(
    'div',
    { className: 'status-remove' },
    el('span', { textContent: `Move the tasks that are ${status.name} to` }),
    where,
    confirm,
    cancel,
  );
}

/** Tells a status was removed, with **Undo** to bring it back with its tasks. */
function offerUndo(
  { context, change }: RowEnv,
  status: ProjectTaskStatus,
  done: RpcResult<'taskStatuses.remove'>,
): void {
  const count = done.taskIds.length;
  const moved =
    count === 0 ? '' : ` ${count} ${count === 1 ? 'task' : 'tasks'} moved.`;
  context.showNotice(`Removed the status ${status.name}.${moved}`, {
    label: 'Undo',
    name: `Bring back the status ${status.name}`,
    run: () =>
      void change(() => context.api.call('taskStatuses.restore', done)),
  });
}
