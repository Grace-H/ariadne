import {
  RUN_HARNESSES,
  RunPermissionMode,
  STARTING_RUN_DEFAULTS,
  type Project,
  type ProjectRunDefaults,
  type RunModel,
} from '@ariadne/contracts';
import { el } from '../../dom.ts';
import { labelled } from '../../picker/choices.ts';
import { createPicker, type Picker } from '../../picker/picker.ts';
import { PERMISSION_MODE_LABEL } from '../../permission-mode-label.ts';
import { settingRow } from '../setting-row.ts';

/** The model choice: Default, the agent's models, and a saved one it no longer lists. */
function modelPicker(
  project: Project,
  defaults: ProjectRunDefaults,
  models: readonly RunModel[],
): Picker {
  const picker = createPicker({ className: 'field' });
  picker.id = 'project-settings-run-model';
  picker.dataset['focusKey'] = `${project.id}:run-model`;
  const listed = models.map((model) => ({
    value: model.id,
    text: model.label,
  }));
  if (defaults.model && !listed.some((c) => c.value === defaults.model))
    listed.push({ value: defaults.model, text: defaults.model });
  picker.setChoices([{ value: '', text: 'Default' }, ...listed]);
  picker.value = defaults.model ?? '';
  return picker;
}

/**
 * The model, permissions and queue rows of a project's run defaults. With
 * no default agent (`chosen` is null) they show what a first choice would
 * start from, switched off until one is picked.
 */
export function runDefaultRows(
  project: Project,
  chosen: ProjectRunDefaults | null,
  models: readonly RunModel[],
  save: (next: ProjectRunDefaults) => void,
): HTMLElement[] {
  const defaults = chosen ?? STARTING_RUN_DEFAULTS;
  const change = (fields: Partial<ProjectRunDefaults>) => {
    if (chosen) save({ ...chosen, ...fields });
  };
  const model = modelPicker(project, defaults, models);
  model.addEventListener('change', () =>
    change({ model: model.value || null }),
  );
  const mode = createPicker({
    className: 'field',
    choices: labelled(RunPermissionMode.options, PERMISSION_MODE_LABEL),
    value: defaults.permissionMode,
  });
  mode.id = 'project-settings-run-permissions';
  mode.dataset['focusKey'] = `${project.id}:run-permissions`;
  mode.addEventListener('change', () =>
    change({ permissionMode: RunPermissionMode.parse(mode.value) }),
  );
  const queue = el('input', { type: 'checkbox', checked: defaults.queue });
  queue.id = 'project-settings-run-queue';
  queue.dataset['focusKey'] = `${project.id}:run-queue`;
  queue.addEventListener('change', () => change({ queue: queue.checked }));
  for (const control of [model, mode, queue]) control.disabled = !chosen;
  return [
    settingRow(
      model,
      'Model',
      chosen
        ? `${RUN_HARNESSES[defaults.harness].name} lists its own models; Default is the one it picks.`
        : 'Choose a default agent first.',
    ),
    settingRow(mode, 'Permissions', 'What a new run may do without asking.'),
    el(
      'div',
      { className: 'settings-field project-setting' },
      el(
        'label',
        { className: 'setting-check', htmlFor: queue.id },
        queue,
        'Add new runs to the queue',
      ),
      el('p', {
        className: 'hint',
        textContent:
          'A queued run waits its turn, then works on a new Git branch in its own copy of the folder. Ctrl+Enter in the new run form follows this; the other button is there too.',
      }),
    ),
  ];
}
