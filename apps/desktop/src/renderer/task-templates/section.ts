import { loadTemplates } from './load.ts';
import type { TaskTemplate, TaskTemplateDraft } from '@ariadne/contracts';
import { button, el, keepingFocus } from '../dom.ts';
import { latestAnswer } from '../latest-answer.ts';
import { createPicker } from '../picker/picker.ts';
import type {
  SettingEntry,
  SettingsContext,
  SettingsPart,
} from '../settings/settings-section.ts';
import { editTemplate, field } from './editor.ts';

/** The settings of the Tasks section that the templates add, as Settings search finds them. */
export const taskTemplateSettings: readonly SettingEntry[] = [
  {
    label: 'Task templates',
    anchor: 'task-templates',
    keywords: ['checklist', 'prefix', 'labels'],
  },
];

/** Draws the task templates into the Tasks section of Settings. */
export function mountTaskTemplates(
  root: HTMLElement,
  { api, connected }: SettingsContext,
): SettingsPart {
  const ui = templatePanel();
  const { project, rows, note, add, list, panel } = ui;
  root.append(panel);
  add.addEventListener('click', () => edit());
  let shown = false;
  let editor: HTMLElement | undefined;
  let busy = false;
  const loads = latestAnswer(() => shown);
  const fail = (error: unknown) => showError(note, error);
  function edit(template?: TaskTemplate, duplicate = false) {
    if (busy) return;
    const asked = loads.ask();
    const projectId = project.value;
    note.textContent = 'Loading fields…';
    void Promise.all([
      api.call('customFields.list'),
      api.call('taskLabels.list'),
    ]).then(
      ([fields, labels]) => {
        if (asked.stale()) return;
        note.textContent = '';
        const view = editTemplate({
          template,
          duplicate,
          fields,
          labels,
          projectId,
          cancel: finish,
          save: async (draft) => {
            await saveDraft(api, draft, duplicate ? undefined : template?.id);
            finish();
          },
        });
        list.hidden = true;
        editor = view.form;
        panel.append(editor);
        view.focus();
      },
      (error: unknown) => {
        if (!asked.stale()) fail(error);
      },
    );
  }
  function finish() {
    editor?.remove();
    editor = undefined;
    list.hidden = false;
    if (shown) {
      add.focus();
      load();
    }
  }
  function del(t: TaskTemplate, remove: HTMLButtonElement) {
    busy = true;
    loads.drop();
    remove.textContent = 'Removing…';
    remove.disabled = project.disabled = add.disabled = true;
    void removeTemplate(api, t, remove).then((error) => {
      busy = false;
      add.disabled = project.disabled = false;
      if (error) fail(error);
      else if (shown) {
        add.focus();
        load();
      }
    });
  }
  function load() {
    if (!shown || busy) return;
    loads.drop();
    if (!connected()) {
      note.textContent = 'Offline. Reconnect to save templates.';
      return;
    }
    if (editor) {
      note.textContent = '';
      return;
    }
    const asked = loads.ask();
    note.textContent = 'Loading templates…';
    void loadTemplates(api, project, asked).then(
      (templates) => {
        if (templates)
          drawTemplates(ui, templates, (t) => templateRow(t, edit, del));
      },
      (error: unknown) => {
        if (!asked.stale()) fail(error);
      },
    );
  }
  project.addEventListener('change', () => {
    rows.replaceChildren();
    load();
  });
  api.onHostEvent((event) => {
    if (
      !editor &&
      (event.event === 'projects.changed' ||
        (event.event === 'taskTemplates.changed' &&
          event.data.projectId === project.value))
    )
      load();
  });
  return {
    show() {
      shown = true;
      load();
    },
    hide() {
      shown = false;
      loads.drop();
    },
    setConnected: load,
  };
}

function templateRow(
  t: TaskTemplate,
  edit: (t: TaskTemplate, duplicate?: boolean) => void,
  del: (t: TaskTemplate, remove: HTMLButtonElement) => void,
) {
  const remove = button(
    'Remove',
    () => {
      if (remove.textContent === 'Remove') {
        remove.textContent = 'Remove?';
        return;
      }
      del(t, remove);
    },
    { className: 'danger small' },
  );
  remove.addEventListener('blur', () => {
    if (!remove.disabled) remove.textContent = 'Remove';
  });
  const actions = [
    button('Edit', () => edit(t)),
    button('Duplicate', () => edit(t, true)),
    remove,
  ];
  actions.forEach((action, i) => {
    action.dataset.focusKey = t.id + i;
    action.title = action.textContent + ' ' + t.name;
  });
  return el(
    'div',
    { className: 'template-actions' },
    el('strong', {}, t.name),
    ...actions,
  );
}

function templatePanel() {
  const project = createPicker({ label: 'Project', className: 'field' });
  const rows = el('div', { className: 'template-form' });
  const note = el('div', { role: 'status' });
  const add = el('button', {
    type: 'button',
    textContent: 'Add template',
    disabled: true,
  });
  const list = el(
    'div',
    { className: 'template-form' },
    field('Project', project),
    rows,
    add,
  );
  const panel = el(
    'div',
    { id: 'task-templates', className: 'template-form' },
    el('h3', {}, 'Task templates'),
    note,
    list,
  );
  return { project, rows, note, add, list, panel };
}
function drawTemplates(
  { project, add, note, rows }: ReturnType<typeof templatePanel>,
  templates: TaskTemplate[],
  row: (template: TaskTemplate) => HTMLElement,
) {
  add.disabled = project.disabled = !project.value;
  note.textContent = !project.value
    ? 'Create a project first.'
    : templates.length
      ? ''
      : 'No templates in this project yet.';
  keepingFocus(rows, () => rows.replaceChildren(...templates.map(row)));
}
function saveDraft(
  api: SettingsContext['api'],
  draft: TaskTemplateDraft,
  id: string | undefined,
) {
  return id
    ? api.call('taskTemplates.update', { ...draft, id })
    : api.call('taskTemplates.create', draft);
}
async function removeTemplate(
  api: SettingsContext['api'],
  t: TaskTemplate,
  remove: HTMLButtonElement,
) {
  try {
    await api.call('taskTemplates.delete', {
      id: t.id,
      projectId: t.projectId,
    });
    return undefined;
  } catch (error) {
    return error;
  } finally {
    remove.disabled = false;
    remove.textContent = 'Remove';
  }
}
function showError(note: HTMLElement, error: unknown) {
  note.textContent =
    error instanceof Error
      ? error.message
      : 'Could not load templates. Try again.';
}
