import {
  activityItemName,
  actorText,
  ProjectStatus,
  MAX_PROJECT_DESCRIPTION,
  type Project,
  type ProjectActivityEntry,
  type RpcParams,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button, el } from '../dom.ts';
import { richText } from '../conversations/rich-text.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { ShowNotice } from '../notice.ts';
import { createPicker } from '../picker/picker.ts';
import { statusChoices } from './status.ts';

export interface OverviewOptions {
  api: Pick<AriadneBridge, 'call' | 'openWebLink'>;
  takeProject(p: Project): void;
  showNotice: ShowNotice;
  onError(error: unknown): void;
  openTask(id: string): void;
  openPage(id: string): void;
}

type Save = (fields: RpcParams<'projects.update'>) => Promise<void>;

function richField(
  key: 'description' | 'goal',
  options: OverviewOptions,
  save: Save,
) {
  const title = key === 'goal' ? 'Goal' : 'Description';
  const hint =
    key === 'goal'
      ? 'What will success look like?'
      : 'What is this project for?';
  const text = el('div');
  const edit = button(
    'Edit',
    () => {
      editor.hidden = false;
      input.focus();
    },
    { className: 'quiet small' },
  );
  edit.setAttribute('aria-label', 'Edit ' + title.toLowerCase());
  const input =
    key === 'goal'
      ? el('textarea', { rows: 3, maxLength: 2000 })
      : el('input', { maxLength: MAX_PROJECT_DESCRIPTION });
  input.className = 'field';
  input.placeholder = hint;
  input.setAttribute('aria-label', title);
  let id = '',
    stored = '';
  const cancel = () => {
    editor.hidden = true;
    input.value = stored;
    edit.focus();
  };
  const submit = button(
    'Save',
    () => {
      const value = input.value;
      const target = id;
      const release = hold(submit);
      save({ id, [key]: value })
        .then(() => {
          if (target === id && value === input.value) cancel();
        }, options.onError)
        .finally(release);
    },
    { className: 'primary small' },
  );
  const editor = el(
    'div',
    { hidden: true },
    input,
    el('p', {
      className: 'hint',
      textContent: 'Use **bold**, *italic* or [link](https://…).',
    }),
    submit,
    button('Cancel', cancel, { className: 'quiet small' }),
  );
  input.addEventListener('keydown', (event: Event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
    if (
      event.key === 'Enter' &&
      (key === 'description' || event.ctrlKey || event.metaKey)
    ) {
      event.preventDefault();
      submit.click();
    }
  });
  const element = el('div', {}, el('h2', {}, title, ' ', edit), text, editor);
  return {
    element,
    show(p: Project) {
      const value = p[key] ?? '';
      if (p.id === id && value === stored) return;
      if (p.id !== id) {
        editor.hidden = true;
        id = p.id;
      }
      if (editor.hidden || input.value === stored) input.value = value;
      stored = value;
      text.replaceChildren(
        value
          ? richText(
              value,
              (target) => {
                if (target.kind === 'web')
                  options.api.openWebLink(target.url).catch(options.onError);
                else if (target.kind === 'task') options.openTask(target.id);
                else if (target.kind === 'page') options.openPage(target.id);
                else options.showNotice('Open this link from the assistant.');
              },
              undefined,
              'live',
            )
          : el('p', { className: 'hint', textContent: hint }),
      );
    },
  };
}

/** Disable a control while it works; the returned function enables it and gives focus back if it had it. */
function hold(
  control: HTMLButtonElement | (HTMLElement & { disabled: boolean }),
) {
  const focused = document.activeElement === control;
  control.disabled = true;
  return () => {
    control.disabled = false;
    if (focused) control.focus();
  };
}

/** What to tell the user when Undo fails; the host's own words are for logs. */
function undoFailure(error: unknown): unknown {
  return error instanceof Error && error.message.includes('status has changed')
    ? new Error(
        'The status changed since, so this can’t be undone. Check the latest update.',
      )
    : error;
}

function scrollParent(node: HTMLElement): HTMLElement | undefined {
  for (let up = node.parentElement; up; up = up.parentElement)
    if (
      up.scrollHeight > up.clientHeight &&
      /auto|scroll/.test(getComputedStyle(up).overflowY)
    )
      return up;
  return undefined;
}

function history(api: OverviewOptions['api']) {
  const loads = latestAnswer();
  let entries: ProjectActivityEntry[] = [];
  let projectId: string | undefined;
  const list = el('ol', { className: 'project-updates' });
  list.tabIndex = -1;
  const message = el('p', { className: 'hint' });
  message.setAttribute('role', 'status');
  const more = button('Show older updates', () => void load(true), {
    className: 'quiet small',
  });
  const retry = button('Try again', () => void load(false), {
    className: 'quiet small',
    hidden: true,
  });
  const element = el('div', {}, message, list, more, retry);
  async function load(append: boolean) {
    if (!projectId) return;
    const mine = loads.ask();
    const before = append ? entries.at(-1) : undefined;
    message.textContent = 'Loading updates…';
    retry.hidden = true;
    const release = hold(more);
    const scroller = scrollParent(element);
    const scrolled = scroller?.scrollTop ?? 0;
    try {
      const result = await api.call('projects.activity', {
        projectId,
        updatesOnly: true,
        limit: append ? 10 : Math.max(1, Math.min(entries.length, 200)),
        ...(before ? { before } : {}),
      });
      if (mine.stale()) return;
      entries = append ? [...entries, ...result.entries] : result.entries;
      message.textContent = entries.length
        ? ''
        : 'No updates yet. Share what changed and what comes next.';
      list.replaceChildren(
        ...entries.map((entry) =>
          el(
            'li',
            {},
            el('time', {
              dateTime: entry.at,
              textContent:
                new Date(entry.at).toLocaleString() +
                ' · ' +
                actorText(entry.actor),
            }),
            el('div', { textContent: activityItemName(entry.item) }),
          ),
        ),
      );
      more.hidden = !result.more;
      if (scroller) scroller.scrollTop = scrolled;
    } catch {
      if (mine.stale()) return;
      message.textContent = 'Couldn’t load updates. Check your connection.';
      retry.hidden = false;
    }
    release();
    if (more.hidden && document.activeElement === document.body) list.focus();
  }
  return {
    element,
    refresh: () => load(false),
    hide: () => loads.drop(),
    show(p: Project) {
      loads.drop();
      if (projectId !== p.id) {
        entries = [];
        list.replaceChildren();
        more.hidden = true;
      }
      projectId = p.id;
      if (p.statusId) void load(false);
      else {
        entries = [];
        list.replaceChildren();
        more.hidden = retry.hidden = true;
        message.textContent =
          'No updates yet. Share what changed and what comes next.';
      }
    },
  };
}

export function createOverview(options: OverviewOptions, changed: () => void) {
  const { api, takeProject, onError, showNotice } = options;
  const updates = history(api);
  const description = richField('description', options, save);
  const goal = richField('goal', options, save);
  const status = createPicker({
    label: 'Project status',
    choices: statusChoices,
    placeholder: 'Set status',
  });
  status.id = 'project-status';
  const note = el('textarea', {
    className: 'field',
    rows: 2,
    maxLength: 500,
    placeholder: 'What changed? What comes next?',
  });
  note.setAttribute('aria-label', 'Status update');
  let current: Project | undefined;
  let hidden = true;
  async function save(fields: RpcParams<'projects.update'>) {
    const saved = await api.call('projects.update', fields);
    takeProject(saved);
    const undoStatus = saved.statusId;
    if (undoStatus && (fields.status || fields.note))
      showNotice(
        fields.note ? 'Posted project update.' : 'Changed project status.',
        {
          label: 'Undo',
          name: 'Undo project update',
          run: () =>
            void save({ id: saved.id, undoStatus }).catch((error: unknown) =>
              onError(undoFailure(error)),
            ),
        },
      );
  }
  status.addEventListener('change', () => {
    if (!current) return;
    const id = current.id;
    const selected = ProjectStatus.parse(status.value);
    const release = hold(status);
    save({ id, status: selected })
      .catch((error: unknown) => {
        status.value = current?.status ?? '';
        onError(error);
      })
      .finally(release);
  });
  const post = button(
    'Post update',
    () => {
      if (!current) return;
      if (!current.status) {
        showNotice('Choose a project status first.');
        status.focus();
        return;
      }
      if (!note.value.trim()) {
        note.focus();
        return;
      }
      const id = current.id;
      const value = note.value;
      const release = hold(post);
      save({ id, note: value })
        .then(() => {
          if (current?.id === id && note.value === value) note.value = '';
        }, onError)
        .finally(release);
    },
    { className: 'small', title: 'Post update (Ctrl+Enter)' },
  );
  note.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      post.click();
    }
  });
  const element = el(
    'section',
    { className: 'home-section project-overview' },
    description.element,
    goal.element,
    el('div', {}, el('h2', {}, 'Status ', status), updates.element, note, post),
  );
  return {
    element,
    refresh: updates.refresh,
    hide() {
      hidden = true;
      status.close();
      updates.hide();
    },
    show(p: Project | undefined) {
      element.hidden = !p;
      if (!p) {
        this.hide();
        return;
      }
      const switched = current?.id !== p.id;
      const updated = current?.statusId !== p.statusId;
      if (switched) {
        status.close();
        note.value = '';
      }
      if (hidden || switched || updated) {
        status.value = p.status ?? '';
        updates.show(p);
        if (!hidden && !switched && updated) changed();
      }
      current = p;
      hidden = false;
      description.show(p);
      goal.show(p);
    },
  };
}
