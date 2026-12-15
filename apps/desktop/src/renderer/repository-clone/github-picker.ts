import type {
  GitHubRepositories,
  GitHubRepository,
  Project,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { latestAnswer } from '../latest-answer.ts';

export interface GitHubPickerOptions {
  api: Pick<AriadneBridge, 'call'>;
  project: Pick<Project, 'id'>;
  /** Whether the dialog is still open, for answers on their way. */
  isOpen(): boolean;
  /** A repository was chosen. */
  pick(repository: GitHubRepository): void;
  /** **Back**, or Escape: to the address. */
  back(): void;
  /** **Sign in as …**: Settings › Identities. */
  openIdentities(): void;
}

/** The dialog's second step: the project's GitHub repositories, to pick one. */
export interface GitHubPicker {
  readonly fields: HTMLElement[];
  readonly search: HTMLInputElement;
  /** Empties the search, as when the step shows again. */
  reset(): void;
  /** Asks the host for the list; the step says what is going on meanwhile. */
  load(): void;
  dispose(): void;
}

/** The repositories whose name or description holds every word typed. */
export function filterRepositories(
  repositories: readonly GitHubRepository[],
  typed: string,
): GitHubRepository[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...repositories];
  return repositories.filter((repository) => {
    const text =
      `${repository.fullName} ${repository.description}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** When it was pushed, in the user's own date format. */
function pushedText(repository: GitHubRepository): string {
  if (repository.pushedAt === null) return 'Empty';
  return `Pushed ${new Date(repository.pushedAt).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })}`;
}

/** One repository as a row: its name (with **Private**), when it was pushed, what it is. */
function repositoryRow(
  repository: GitHubRepository,
  pick: (repository: GitHubRepository) => void,
): HTMLButtonElement {
  const item = button('', () => pick(repository), {
    className: 'github-repo',
  });
  item.setAttribute('role', 'option');
  const name = el(
    'span',
    { className: 'github-repo-name' },
    repository.fullName,
  );
  if (repository.isPrivate)
    name.append(el('span', { className: 'github-repo-private' }, 'Private'));
  item.append(
    name,
    el('span', { className: 'github-repo-meta' }, pushedText(repository)),
  );
  if (repository.description !== '')
    item.append(
      el('span', { className: 'github-repo-about' }, repository.description),
    );
  return item;
}

/**
 * **Choose from GitHub…** (#1200): the repositories of the project's GitHub
 * account and its organisations, found by typing, newest push first, with
 * private ones marked. The list is asked for once and filtered here, so
 * typing never redraws the field; the answer lands only while it is the
 * newest and the dialog is open.
 */
export function createGitHubPicker(options: GitHubPickerOptions): GitHubPicker {
  const answers = latestAnswer(options.isOpen);
  const search = el('input', {
    type: 'search',
    id: 'clone-github-search',
    className: 'field',
    placeholder: 'Search your repositories',
    spellcheck: false,
    autocomplete: 'off',
  });
  search.setAttribute('aria-label', 'Search your GitHub repositories');
  const status = el('p', { className: 'hint', id: 'clone-github-status' });
  status.setAttribute('role', 'status');
  const list = el('div', { className: 'github-repositories' });
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Repositories');
  const action = el('div', { className: 'github-picker-action' });
  let loaded: GitHubRepositories | undefined;

  function say(words: string): void {
    status.textContent = words;
  }

  function rows(): HTMLButtonElement[] {
    return [...list.querySelectorAll<HTMLButtonElement>('button.github-repo')];
  }

  function draw(): void {
    list.replaceChildren();
    if (loaded?.status !== 'ok') return;
    const shown = filterRepositories(loaded.repositories, search.value);
    for (const repository of shown)
      list.append(repositoryRow(repository, options.pick));
    if (loaded.repositories.length === 0)
      say(`${loaded.login ?? 'This account'} has no repositories on GitHub.`);
    else if (shown.length === 0)
      say(`No repository matches “${search.value}”.`);
    else
      say(
        `${shown.length} ${shown.length === 1 ? 'repository' : 'repositories'} of ${loaded.login ?? 'GitHub'}.${loaded.note === '' ? '' : ` ${loaded.note}`}`,
      );
  }

  function showProblem(result: GitHubRepositories): void {
    say(result.message);
    action.replaceChildren(
      result.status === 'signed-out'
        ? button(`Sign in as ${result.identityName}`, options.openIdentities, {
            className: 'primary',
          })
        : button('Try again', load, { className: 'quiet' }),
    );
  }

  function load(): void {
    const asked = answers.ask();
    // The button pressed is about to go: keep the keyboard in the dialog.
    if (action.contains(document.activeElement)) search.focus();
    loaded = undefined;
    action.replaceChildren();
    list.replaceChildren();
    say('Loading your repositories…');
    options.api
      .call('repositories.githubList', { projectId: options.project.id })
      .then((result) => {
        if (asked.stale()) return;
        loaded = result;
        if (result.status === 'ok') {
          draw();
          // The user may have moved on while it loaded: only take the
          // keyboard if it is still in nothing.
          if (document.activeElement === document.body) search.focus();
        } else showProblem(result);
      })
      .catch((error: unknown) => {
        if (asked.stale()) return;
        say(`Could not load the repositories: ${errorText(error)}`);
        action.replaceChildren(
          button('Try again', load, { className: 'quiet' }),
        );
      });
  }

  search.addEventListener('input', draw);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      rows()[0]?.focus();
    } else if (event.key === 'Enter') {
      // The first match, never one the list may be about to drop.
      event.preventDefault();
      rows()[0]?.click();
    }
  });
  list.addEventListener('keydown', (event) => {
    const all = rows();
    const at = all.indexOf(event.target as HTMLButtonElement);
    if (at < 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      all[Math.min(at + 1, all.length - 1)]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      (at === 0 ? search : all[at - 1])?.focus();
    }
  });
  const root = el(
    'div',
    { className: 'github-picker' },
    search,
    status,
    list,
    action,
  );
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    // Back to the address; the dialog itself stays.
    event.preventDefault();
    event.stopPropagation();
    options.back();
  });

  return {
    fields: [root],
    search,
    reset: () => {
      search.value = '';
    },
    load,
    dispose: () => answers.drop(),
  };
}
