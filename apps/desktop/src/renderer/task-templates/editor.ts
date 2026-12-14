import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  TaskTemplateDraft,
  type CustomField,
  type TaskLabel,
  type TaskTemplate,
} from '@ariadne/contracts';
import { createDatePicker } from '../date-picker/date-picker.ts';
import { button, el } from '../dom.ts';
import { labelled } from '../picker/choices.ts';
import { createPicker } from '../picker/picker.ts';
import { PRIORITY_LABELS } from '../tasks/task-fields.ts';
import { STATUS_LABELS } from '../tasks/task-moves.ts';

export const field = (name: string, control: HTMLElement) =>
  el('label', { className: 'template-field' }, name, control);

type Values = TaskTemplateDraft['fieldValues'];
/** What a template's parts are called in a problem message. */
const FIELD_WORDS: Record<string, string> = {
  name: 'Name',
  prefix: 'Title prefix',
  description: 'Description',
  checklist: 'Checklist',
  priority: 'Priority',
  status: 'Status',
  labels: 'Labels',
  fieldValues: 'Fields',
};
function customInput(f: CustomField, value: Values[string] | undefined) {
  const className = 'field';
  if (f.type === 'date')
    return createDatePicker({
      className,
      label: f.name,
      value: typeof value === 'object' ? value.start : '',
    });
  if (f.type === 'choice')
    return createPicker({
      className,
      label: f.name,
      choices: [
        { value: '', text: 'None' },
        ...f.choices.map((c) => ({ value: c.id, text: c.name })),
      ],
      value: typeof value === 'object' ? '' : String(value ?? ''),
    });
  return el('input', {
    className,
    type: f.type === 'number' ? 'number' : 'text',
    step: 'any',
    maxLength: 2000,
    value: typeof value === 'object' ? '' : String(value ?? ''),
  });
}

interface EditorOptions {
  projectId: string;
  template?: TaskTemplate | undefined;
  duplicate: boolean;
  fields: CustomField[];
  labels: TaskLabel[];
  save(draft: TaskTemplateDraft): Promise<void>;
  cancel(): void;
}

function controls(options: EditorOptions) {
  const { template, projectId, duplicate } = options;
  const base = template?.name ?? '';
  const className = 'field';
  const name = el('input', {
    className,
    required: true,
    maxLength: 80,
    value: duplicate ? 'Copy of ' + base : base,
  });
  const prefix = el('input', {
    className,
    maxLength: 200,
    value: template?.prefix ?? '',
    placeholder: '[Bug] ',
  });
  const description = el('textarea', {
    className,
    rows: 4,
    maxLength: 20000,
    value: template?.description ?? '',
  });
  const checklist = el('textarea', {
    className,
    rows: 3,
    maxLength: 50100,
    value: template?.checklist.join('\n') ?? '',
  });
  const status = createPicker({
    className,
    choices: labelled(TASK_STATUSES, STATUS_LABELS),
    value: template?.status ?? 'todo',
  });
  const priority = createPicker({
    className,
    choices: labelled(TASK_PRIORITIES, PRIORITY_LABELS),
    value: template?.priority ?? 'none',
  });
  const labels = options.labels.map((l) => ({
    label: l,
    box: el('input', {
      type: 'checkbox',
      checked: template?.labels.includes(l.id) ?? false,
    }),
  }));
  const fields = options.fields
    .filter((f) => f.projectId === projectId)
    .map((f) => ({ f, input: customInput(f, template?.fieldValues[f.id]) }));
  return {
    name,
    prefix,
    description,
    checklist,
    status,
    priority,
    labels,
    fields,
  };
}
export function editTemplate(options: EditorOptions) {
  const {
    name,
    prefix,
    description,
    checklist,
    status,
    priority,
    labels,
    fields,
  } = controls(options);
  const { projectId } = options;
  const problem = el('div', { role: 'alert' });
  const submit = el('button', {
    type: 'submit',
    className: 'primary',
    textContent: 'Save template',
  });
  const cancel = button('Cancel', options.cancel);
  const form = el(
    'form',
    { className: 'template-form' },
    field('Template name', name),
    field('Title prefix', prefix),
    field('Description (Markdown)', description),
    field('Checklist (one item per line)', checklist),
    field('Status', status),
    field('Priority', priority),
    el(
      'div',
      { className: 'template-actions' },
      'Labels',
      ...labels.map(({ label, box }) => el('label', {}, box, ' ', label.name)),
    ),
    ...fields.map(({ f, input }) => field(f.name, input)),
    problem,
    el('div', { className: 'template-actions' }, cancel, submit),
  );
  if (!labels.length)
    form
      .querySelector('.template-actions')
      ?.append('Add labels to a task first.');
  // Esc cancels the editor, not Settings behind it.
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || cancel.disabled)
      return;
    event.preventDefault();
    event.stopPropagation();
    options.cancel();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const fieldValues: Values = {};
    for (const { f, input } of fields) {
      const v = input.value;
      if (v)
        fieldValues[f.id] =
          f.type === 'date'
            ? { start: v }
            : f.type === 'number'
              ? Number(v)
              : v;
    }
    const draft = TaskTemplateDraft.safeParse({
      projectId,
      name: name.value,
      prefix: prefix.value,
      description: description.value,
      checklist: checklist.value
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      priority: priority.value,
      status: status.value,
      labels: labels.filter((l) => l.box.checked).map((l) => l.label.id),
      fieldValues,
    });
    if (!draft.success) {
      const issue = draft.error.issues[0];
      const where = String(issue?.path[0] ?? '');
      problem.textContent = `${FIELD_WORDS[where] ?? 'Template'}: ${issue?.message ?? 'Check the values.'}`;
      return;
    }
    submit.textContent = 'Saving…';
    submit.disabled = cancel.disabled = true;
    void options.save(draft.data).catch((error: unknown) => {
      problem.textContent =
        error instanceof Error ? error.message : 'Could not save. Try again.';
      submit.textContent = 'Save template';
      submit.disabled = cancel.disabled = false;
    });
  });
  return {
    form,
    focus: () => {
      name.focus();
      name.select();
    },
  };
}
