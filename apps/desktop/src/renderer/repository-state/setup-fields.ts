import {
  copyPathProblem,
  MAX_COPY_FILES,
  MAX_SETUP_COMMAND_CHARS,
  type Project,
  type RepositoryState,
  type SetupResult,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { showFieldProblem } from '../field-problem/field-problem.ts';
import type { ProjectSettingsContext } from '../project-settings/group.ts';
import { settingRow } from '../project-settings/setting-row.ts';

/** What the group remembers of the setup commands run from this section. */
export interface SetupRuns {
  /** Repositories whose command is running now, by project and top folder. */
  readonly running: Set<string>;
  /** What each ended command printed, by project and top folder. */
  readonly results: Map<string, SetupResult>;
  run(project: Project, root: string): void;
}

/** The key a repository goes by in `SetupRuns`. */
export const setupKey = (project: Pick<Project, 'id'>, root: string) =>
  `${project.id}\0${root}`;

/**
 * A repository's **Setup command** and **Copy into run copies** (#1081):
 * what runs after a clone and in each new copy of a run before its agent
 * starts, and which ignored files (`.env`) are copied in. **Run setup**
 * tries the command in the linked folder now and shows what it printed.
 */
export function setupFields({
  context,
  project,
  repository,
  runs,
}: {
  context: ProjectSettingsContext;
  project: Project;
  repository: RepositoryState;
  runs: SetupRuns;
}): HTMLElement[] {
  const { setup } = repository;
  const root = repository.root;
  const save = (change: SetupChange) =>
    context.repositoryStates.setSetup(project.id, root, {
      ...(change.command !== undefined && { command: change.command }),
      ...(change.copy !== undefined && { copy: [...change.copy] }),
    });

  const command = el('input', {
    type: 'text',
    id: `project-settings-setup-${root}`,
    className: 'field',
    value: setup.command ?? '',
    placeholder: setup.suggested?.command ?? 'pnpm install',
    spellcheck: false,
    autocomplete: 'off',
    maxLength: MAX_SETUP_COMMAND_CHARS,
  });
  command.dataset['focusKey'] = `setup-command:${root}`;
  command.setAttribute('aria-label', `Setup command for ${repository.name}`);
  // Typing not saved yet holds redraws, so a host event doesn't replace it.
  command.addEventListener('input', () => {
    command.dataset['typed'] = String(
      command.value.trim() !== (setup.command ?? ''),
    );
  });
  command.addEventListener('change', () => {
    const typed = command.value.trim();
    delete command.dataset['typed'];
    if ((typed === '' ? null : typed) === setup.command) return;
    save({ command: typed === '' ? null : typed }).catch((error: unknown) => {
      context.onError(error);
      command.value = setup.command ?? '';
    });
  });

  const key = setupKey(project, root);
  const running = runs.running.has(key);
  const runButton = button(running ? 'Running…' : 'Run setup', () =>
    runs.run(project, root),
  );
  runButton.className = 'small';
  runButton.disabled = setup.command === null;
  if (running) runButton.setAttribute('aria-disabled', 'true');
  runButton.title =
    setup.command === null
      ? 'Write a setup command first'
      : 'Runs the command in the linked folder now, to see it work';
  runButton.setAttribute('aria-label', `Run setup for ${repository.name}`);
  runButton.dataset['focusKey'] = `setup-run:${root}`;
  const commandRow = settingRow(
    el('div', { className: 'setup-command' }, command, runButton),
    'Setup command',
    'Runs once after a clone and in each new copy a queued run works in, before the agent starts. A failure stops the run with its output and Retry.',
  );
  // The row's label points at the field itself, not at the wrapper.
  commandRow.querySelector('label')?.setAttribute('for', command.id);

  const fields: HTMLElement[] = [commandRow];
  const { suggested } = setup;
  if (suggested !== null && suggested.command !== setup.command) {
    const use = button('Use it', () => {
      save({ command: suggested.command }).catch(context.onError);
    });
    use.className = 'small';
    use.dataset['focusKey'] = `setup-use:${root}`;
    use.setAttribute('aria-label', `Use ${suggested.command} as the setup`);
    fields.push(
      el(
        'p',
        { className: 'hint setup-suggestion' },
        el('span', {
          textContent: `The repository has ${suggested.file}, which suggests `,
        }),
        el('code', { textContent: suggested.command }),
        el('span', { textContent: '. ' }),
        use,
      ),
    );
  }
  const result = runs.results.get(key);
  if (result !== undefined) fields.push(resultBlock(result));
  fields.push(copyBlock({ context, repository, save }));
  return fields;
}

/** A change to a repository's setup: what is left out stays as it is. */
type SetupChange = {
  command?: string | null;
  copy?: readonly string[];
};

/** What the last **Run setup** printed, as a status. */
function resultBlock(result: SetupResult): HTMLElement {
  const block = el(
    'div',
    { className: result.ok ? 'setup-result' : 'setup-result setup-failed' },
    el('p', {
      textContent: result.ok
        ? `Ran ${result.command}: it worked.`
        : `Ran ${result.command}: it failed.`,
    }),
    el('pre', { textContent: result.output || '(no output)' }),
  );
  block.setAttribute('role', result.ok ? 'status' : 'alert');
  return block;
}

/** **Copy into run copies**: the chosen files, those that could be, and a field for others. */
function copyBlock({
  context,
  repository,
  save,
}: {
  context: ProjectSettingsContext;
  repository: RepositoryState;
  save: (change: SetupChange) => Promise<void>;
}): HTMLElement {
  const { setup, root } = repository;
  const apply = (copy: readonly string[], focus?: string) =>
    save({ copy }).then(
      () => {
        if (focus !== undefined) context.focus(focus);
      },
      (error: unknown) => context.onError(error),
    );

  const list = el('ul', { className: 'setup-copy' });
  list.setAttribute(
    'aria-label',
    `Files copied into ${repository.name} copies`,
  );
  for (const path of setup.copy) {
    const remove = button('Remove', () => {
      void apply(
        setup.copy.filter((each) => each !== path),
        `setup-add:${root}`,
      ).then(() =>
        context.showNotice(`Stopped copying ${path}.`, {
          label: 'Undo',
          name: `Copy ${path} again`,
          run: () => void apply(setup.copy),
        }),
      );
    });
    remove.className = 'quiet small';
    remove.setAttribute('aria-label', `Stop copying ${path}`);
    remove.dataset['focusKey'] = `setup-remove:${root}:${path}`;
    list.append(el('li', {}, el('code', { textContent: path }), remove));
  }

  const full = setup.copy.length >= MAX_COPY_FILES;
  const add = el('input', {
    type: 'text',
    id: `project-settings-copy-${root}`,
    className: 'field',
    placeholder: '.env',
    spellcheck: false,
    autocomplete: 'off',
    disabled: full,
  });
  add.dataset['focusKey'] = `setup-add:${root}`;
  add.setAttribute('aria-label', `A file to copy from ${repository.name}`);
  const addButton = button('Add file', () => submit());
  addButton.className = 'small';
  addButton.disabled = full;
  function submit(): void {
    const path = add.value.trim().replaceAll('\\', '/');
    if (path === '') return;
    const problem = copyPathProblem(path);
    if (problem !== null) {
      showFieldProblem(add, problem);
      add.focus();
      return;
    }
    if (setup.copy.includes(path)) {
      showFieldProblem(add, 'That file is in the list already.');
      return;
    }
    showFieldProblem(add, '');
    delete add.dataset['typed'];
    void apply([...setup.copy, path], `setup-add:${root}`);
  }
  add.addEventListener('input', () => {
    showFieldProblem(add, '');
    add.dataset['typed'] = String(add.value !== '');
  });
  add.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    submit();
  });

  const found = setup.candidates.map((path) => {
    const use = button(`Copy ${path}`, () => {
      void apply([...setup.copy, path], `setup-add:${root}`);
    });
    use.className = 'small';
    use.disabled = full;
    use.dataset['focusKey'] = `setup-candidate:${root}:${path}`;
    return use;
  });

  const hint =
    setup.copy.length === 0
      ? 'Git leaves files like .env out of a copy. Name the ignored files each run’s copy should get; only ignored files under 1 MB are copied.'
      : 'Copied from the repository’s top folder into each new copy, if Git ignores them there.';
  const block = settingRow(
    el(
      'div',
      { className: 'setup-copy-field' },
      list,
      el('div', { className: 'setup-copy-add' }, add, addButton),
    ),
    'Copy into run copies',
    hint,
  );
  block.querySelector('label')?.setAttribute('for', add.id);
  if (found.length > 0)
    block.append(
      el(
        'div',
        { className: 'setup-candidates' },
        el('span', { className: 'hint', textContent: 'Found here: ' }),
        ...found,
      ),
    );
  return block;
}
