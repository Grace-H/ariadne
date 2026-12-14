import { loadTemplates } from './load.ts';
import {
  MAX_TASK_TITLE_CHARS,
  type Task,
  type TaskTemplate,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button, el, uniqueId } from '../dom.ts';
import { latestAnswer } from '../latest-answer.ts';
import { modalDialog, setOthersInert } from '../modal.ts';
import { createPicker } from '../picker/picker.ts';
import { field } from './editor.ts';

interface Options {
  api: Pick<AriadneBridge, 'call' | 'onHostEvent'>;

  selected: string | undefined;
  created(task: Task): void;
}

function taskDialog(close: () => void) {
  const heading = el(
    'h2',
    { id: uniqueId('template-title') },
    'New task from template',
  );
  const project = createPicker({
    className: 'field',
  });
  const template = createPicker({
    className: 'field',
    placeholder: 'Choose a template',
  });
  const title = el('input', {
    className: 'field',
    maxLength: MAX_TASK_TITLE_CHARS,
  });
  const note = el('div', { role: 'status' });
  const cancel = button('Cancel', close);
  const submit = el('button', {
    className: 'primary',
    type: 'submit',
    textContent: 'Create task',
    disabled: true,
  });
  const form = el(
    'form',
    { className: 'template-form' },
    heading,
    field('Project', project),
    field('Template', template),
    field('Task title', title),
    note,
    el('div', { className: 'dialog-actions' }, cancel, submit),
  );
  const dialog = modalDialog(heading.id, form);
  return { project, template, title, note, cancel, submit, form, dialog };
}
export function chooseTaskTemplate(options: Options) {
  const { api, created } = options;
  const previous = document.activeElement;
  const { project, template, title, note, cancel, submit, form, dialog } =
    taskDialog(close);
  document.body.append(dialog);
  dialog.hidden = false;
  setOthersInert(dialog, true);
  const loads = latestAnswer(() => dialog.isConnected);
  let templates: TaskTemplate[] = [];
  let saving = false;
  const stop = api.onHostEvent((event) => {
    if (
      !saving &&
      (event.event === 'projects.changed' ||
        (event.event === 'taskTemplates.changed' &&
          event.data.projectId === project.value))
    )
      load(true);
  });
  function close(restoreFocus = true) {
    if (saving || !dialog.isConnected) return;
    loads.drop();
    stop();
    setOthersInert(dialog, false);
    dialog.remove();
    if (restoreFocus && previous instanceof HTMLElement) previous.focus();
  }
  function preview() {
    const chosen = templates.find((t) => t.id === template.value);
    submit.disabled = !chosen;
    note.textContent = chosen?.prefix
      ? 'Title starts with “' + chosen.prefix + '”'
      : '';
    title.maxLength = MAX_TASK_TITLE_CHARS - (chosen?.prefix.length ?? 0);
  }
  /** A host event reloads quietly: it keeps the choice, the title and the focus. */
  function load(quiet = false) {
    const asked = loads.ask();
    const chosen = template.value;
    if (!quiet) {
      template.disabled = submit.disabled = true;
      note.textContent = 'Loading templates…';
    }
    void loadTemplates(api, project, asked, options.selected).then(
      (list) => {
        if (!list) return;
        templates = list;
        template.setChoices(list.map((t) => ({ text: t.name, value: t.id })));
        if (quiet && list.some((t) => t.id === chosen)) template.value = chosen;
        template.disabled = !list.length;
        preview();
        if (!list.length)
          note.textContent = project.value
            ? 'Add a template for this project in Settings › Tasks.'
            : 'Create a project first, then add a template in Settings › Tasks.';
        else if (document.activeElement === cancel)
          (template.value ? title : template).focus();
      },
      (error: unknown) => {
        if (!asked.stale())
          note.textContent =
            error instanceof Error ? error.message : 'Reconnect and try again.';
      },
    );
  }
  project.addEventListener('change', () => load());
  template.addEventListener('change', preview);
  function savingState(value: boolean) {
    saving = value;
    submit.textContent = value ? 'Creating…' : 'Create task';
    for (const control of [submit, project, template, title, cancel])
      control.disabled = value;
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    savingState(true);
    void api
      .call('taskTemplates.apply', {
        id: template.value,
        projectId: project.value,
        title: title.value,
      })
      .then(
        (task) => {
          saving = false;
          // The old task may still own the title field until the new one opens.
          close(false);
          created(task);
        },
        (error: unknown) => {
          savingState(false);
          note.textContent =
            error instanceof Error
              ? error.message
              : 'Could not create the task. Try again.';
          title.focus();
        },
      );
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.stopPropagation();
      close();
    }
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close();
  });
  cancel.focus();
  load();
}
