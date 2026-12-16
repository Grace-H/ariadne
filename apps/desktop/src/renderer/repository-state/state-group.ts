import type {
  BranchStart,
  Project,
  RepositoryState,
  SetupResult,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { createPicker } from '../picker/picker.ts';
import type {
  ProjectSettingsContext,
  ProjectSettingsGroup,
} from '../project-settings/group.ts';
import { settingRow } from '../project-settings/setting-row.ts';
import { setupFields, setupKey, type SetupRuns } from './setup-fields.ts';
import {
  branchStartChoices,
  branchText,
  changesText,
  defaultBranchText,
  fetchedText,
  syncText,
} from './state-text.ts';

/**
 * Settings › Projects › Repositories (#1080): each linked repository's
 * branch, default branch, how far it is from the remote and what is not
 * committed, **Fetch**, and **New branches start from**, which decides the
 * commit queued runs and schedules branch from.
 */
export const repositoryStateGroup: ProjectSettingsGroup = {
  id: 'repositories',
  title: 'Repositories',
  settings: [
    {
      label: 'Fetch',
      help: 'Fetches a linked repository from its remote, as the project’s identity, to see how far behind it is.',
      keywords: ['git', 'pull', 'remote', 'behind', 'ahead', 'branch', 'sync'],
      anchor: 'project-settings-repositories',
    },
    {
      label: 'New branches start from',
      help: 'Whether a queued run or schedule branches from the repository’s default branch or from the branch checked out.',
      keywords: ['default branch', 'main', 'base', 'worktree', 'run', 'queue'],
      // Drawn once the repositories are read: the group stands for it.
      anchor: 'project-settings-repositories',
    },
    {
      label: 'Setup command',
      help: 'A command run after a clone and in each new copy a queued run works in, before the agent starts, such as pnpm install.',
      keywords: [
        'install',
        'dependencies',
        'npm',
        'pnpm',
        'yarn',
        'pip',
        'build',
        'worktree',
        'run copy',
        'retry',
      ],
      anchor: 'project-settings-repositories',
    },
    {
      label: 'Copy into run copies',
      help: 'Ignored files such as .env that are copied into each run’s copy, since Git leaves them out.',
      keywords: [
        'env',
        'secrets',
        'ignored',
        'dotenv',
        'worktree',
        'copy files',
      ],
      anchor: 'project-settings-repositories',
    },
  ],
  mount(context) {
    /** Projects asked about while the section shows. */
    const asked = new Set<string>();
    const failed = new Map<string, string>();
    /** Repositories being fetched, by project and top folder. */
    const fetching = new Set<string>();
    /** Setup commands run from here (**Run setup**), and what they printed. */
    const setups: SetupRuns = {
      running: new Set<string>(),
      results: new Map<string, SetupResult>(),
      run(project, root) {
        const key = setupKey(project, root);
        if (setups.running.has(key)) return;
        setups.running.add(key);
        setups.results.delete(key);
        context.redraw();
        context.repositoryStates
          .runSetup(project.id, root)
          .then((result) => setups.results.set(key, result))
          .catch((error: unknown) => context.showNotice(errorText(error)))
          .finally(() => {
            setups.running.delete(key);
            context.redraw();
            context.focus(`setup-run:${root}`);
          });
      },
    };
    let shown: string | undefined;
    let stops: (() => void)[] = [];

    function load(projectId: string): void {
      context.repositoryStates.load(projectId).then(
        () => failed.delete(projectId),
        (error: unknown) => {
          failed.set(projectId, errorText(error));
          context.redraw();
        },
      );
    }

    /** Branches change outside Ariadne: look again when the window returns. */
    const onFocus = () => {
      if (shown !== undefined) load(shown);
    };

    function fetch(project: Project, root: string): void {
      const key = `${project.id}\0${root}`;
      if (fetching.has(key)) return;
      fetching.add(key);
      context.redraw();
      context.repositoryStates
        .fetch(project.id, root)
        .catch((error: unknown) => context.showNotice(errorText(error)))
        .finally(() => {
          fetching.delete(key);
          context.redraw();
        });
    }

    function draw(project: Project): Node[] {
      shown = project.id;
      if (!asked.has(project.id)) {
        asked.add(project.id);
        load(project.id);
      }
      const state = context.repositoryStates.get(project.id);
      const why = failed.get(project.id);
      if (!state)
        return [
          why === undefined
            ? el('p', {
                className: 'hint',
                textContent: 'Looking at the repositories…',
              })
            : retryRow(why, () => load(project.id)),
        ];
      if (!state.git)
        return [
          el('p', {
            className: 'hint',
            textContent:
              'Git is not installed on this computer, so repositories can’t be read. Install Git, then come back.',
          }),
        ];
      if (state.repositories.length === 0)
        return [
          el('p', {
            className: 'hint',
            textContent:
              'No linked folder on this computer is in a Git repository. Link one, or clone a repository, above.',
          }),
        ];
      const list = el('ul', { className: 'repository-states' });
      list.setAttribute('aria-label', `Repositories of ${project.name}`);
      list.append(
        ...state.repositories.map((repository) =>
          repositoryRow({
            context,
            project,
            repository,
            busy: fetching.has(`${project.id}\0${repository.root}`),
            fetch,
            setups,
          }),
        ),
      );
      return [list];
    }

    return {
      draw,
      show() {
        asked.clear();
        stops = [context.repositoryStates.onChange(() => context.redraw())];
        window.addEventListener('focus', onFocus);
      },
      hide() {
        for (const stop of stops) stop();
        stops = [];
        window.removeEventListener('focus', onFocus);
        shown = undefined;
      },
    };
  },
};

/** Why the repositories couldn't be read, with Try again. */
function retryRow(why: string, retry: () => void): HTMLElement {
  const again = button('Try again', retry, { className: 'small' });
  again.dataset['focusKey'] = 'repository-states:retry';
  return el(
    'p',
    { className: 'hint' },
    el('span', { textContent: `Couldn’t read the repositories: ${why} ` }),
    again,
  );
}

/** One repository: what it is on disk, **Fetch**, and where branches start. */
function repositoryRow({
  context,
  project,
  repository,
  busy,
  fetch,
  setups,
}: {
  context: ProjectSettingsContext;
  project: Project;
  repository: RepositoryState;
  /** A fetch of it is working. */
  busy: boolean;
  fetch: (project: Project, root: string) => void;
  setups: SetupRuns;
}): HTMLElement {
  const lines = [
    `${branchText(repository)} · ${defaultBranchText(repository)}`,
    syncText(repository),
    changesText(repository),
    ...(repository.remote ? [fetchedText(repository)] : []),
  ];
  const text = el(
    'div',
    { className: 'repository-state-text' },
    el('strong', { textContent: repository.name }),
    ...lines.map((line) => el('span', { textContent: line })),
  );
  text.title = repository.root;
  const fetchButton = button(busy ? 'Fetching…' : 'Fetch', () =>
    fetch(project, repository.root),
  );
  fetchButton.className = 'small';
  // Busy stays focusable (aria-disabled): a disabled button drops the keyboard.
  fetchButton.disabled = !repository.remote;
  if (busy) fetchButton.setAttribute('aria-disabled', 'true');
  fetchButton.title = repository.remote
    ? 'Fetch from the remote as the project’s identity; nothing in the folder changes'
    : 'This repository has no remote';
  fetchButton.setAttribute('aria-label', `Fetch ${repository.name}`);
  fetchButton.dataset['focusKey'] = `fetch:${repository.root}`;
  const start = createPicker({ className: 'field repository-branch-start' });
  start.id = `project-settings-branch-start-${repository.root}`;
  start.dataset['focusKey'] = `branch-start:${repository.root}`;
  start.setChoices(branchStartChoices(repository));
  start.value = repository.branchStart;
  start.addEventListener('change', () => {
    const chosen = start.value as BranchStart;
    context.repositoryStates
      .setBranchStart(project.id, repository.root, chosen)
      .catch((error: unknown) => {
        context.onError(error);
        start.value = repository.branchStart;
      });
  });
  const row = el(
    'li',
    { className: 'repository-state' },
    el('div', { className: 'repository-state-head' }, text, fetchButton),
    settingRow(
      start,
      'New branches start from',
      'Queued runs and schedules branch from here, so they don’t build on whatever was left checked out.',
    ),
    ...setupFields({ context, project, repository, runs: setups }),
  );
  return row;
}
