import {
  MAX_PROJECT_STATUSES,
  STATUS_KIND_LABELS,
  type StatusKind,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { statusRow, type RowEnv } from './statuses-rows.ts';

/** What a status of each kind means, under its group's heading. */
const KIND_HINTS: Record<StatusKind, string> = {
  backlog: 'Ideas not yet planned. Counts as not started.',
  unstarted: 'Planned, ready to pick up. Counts as not started.',
  started: 'Being worked on.',
  completed: 'Finished. Counts as done.',
  canceled: 'Dropped. Counts as done.',
};

/** A project that has not set its own: the three built in, to customise. */
export function builtInStatuses({ context, project, change }: RowEnv): Node[] {
  const make = button('Customise statuses', () => {
    void change(() =>
      context.api.call('taskStatuses.customize', { projectId: project.id }),
    ).then(() => context.focus('statuses:add:started'));
  });
  make.id = 'project-settings-statuses';
  make.dataset['focusKey'] = 'statuses:customize';
  make.disabled = project.archivedAt !== null;
  return [
    el('p', {
      className: 'hint',
      textContent:
        'This project uses To do, Doing and Done. Customise them to add your own, such as Backlog, In review or Cancelled.',
    }),
    el('div', { className: 'settings-actions' }, make),
  ];
}

/** Adds a status of `kind` named so it differs from the others. */
function addStatus(env: RowEnv, kind: StatusKind): void {
  const { context, project, change } = env;
  const names = new Set(env.all.map((s) => s.name.toLowerCase()));
  let name = 'New status';
  for (let n = 2; names.has(name.toLowerCase()); n += 1)
    name = `New status ${n}`;
  void change(() =>
    context.api.call('taskStatuses.create', {
      projectId: project.id,
      name,
      kind,
    }),
  ).then((made) => {
    if (made) context.focus(`statuses:name:${made.id}`);
  });
}

/** One group of a project's statuses, its heading and **Add…** included. */
export function statusGroup(env: RowEnv, kind: StatusKind): HTMLElement {
  const own = env.all.filter((status) => status.kind === kind);
  const word = STATUS_KIND_LABELS[kind].toLowerCase();
  const title = el('h4', {
    className: 'status-group-title',
    textContent: STATUS_KIND_LABELS[kind],
    id: `status-group-${kind}`,
  });
  const rows = el(
    'ul',
    { className: 'status-rows' },
    ...own.map((status, at) =>
      statusRow(env, status, { at, among: own.length }),
    ),
  );
  rows.setAttribute('aria-labelledby', title.id);
  if (own.length === 0)
    rows.append(
      el('li', { className: 'hint', textContent: `No ${word} status.` }),
    );
  const add = button(`Add ${word}…`, () => addStatus(env, kind));
  add.className = 'quiet small';
  add.dataset['focusKey'] = `statuses:add:${kind}`;
  add.disabled = env.all.length >= MAX_PROJECT_STATUSES;
  if (add.disabled)
    add.title = `A project has at most ${MAX_PROJECT_STATUSES} statuses.`;
  return el(
    'section',
    { className: 'status-group' },
    title,
    el('p', { className: 'hint', textContent: KIND_HINTS[kind] }),
    rows,
    add,
  );
}
