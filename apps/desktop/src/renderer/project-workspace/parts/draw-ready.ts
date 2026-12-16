import {
  isArchived,
  type ConnectionId,
  type Project,
  type ProjectFolder,
  type SharedFolderState,
  type ProjectWorkspace,
} from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { icon } from '../../icons.ts';
import { plural } from '../../plural.ts';
import type { AgentProblem, ReadyNote } from '../ready-agents.ts';
import {
  folderName,
  readyProblems,
  type ReadyProblem,
} from '../workspace-state.ts';

/** What the Ready to work block's buttons do. */
export interface ReadyActions {
  /** Restores an archived project, with Undo. */
  restore(project: Project): void;
  /** Asks for folders to link to the project, right here. */
  linkFolders(project: Project): void;
  /** **Make it again**: makes a shared folder that went, where it was. */
  remakeShared(project: Project): void;
  /** **Choose a shared folder…**: picks a folder to share. */
  chooseShared(project: Project): void;
  /** **Find it…**: asks where a missing linked folder is now, and links that. */
  findFolder(project: Project, path: string): void;
  /** **Clone again…**: clones a missing folder from where it came from. */
  cloneAgain(
    project: Project,
    folder: ProjectFolder,
    opener: HTMLElement,
  ): void;
  /** Opens Settings on the row where `connection` signs in or is set up. */
  signInAgent(connection: ConnectionId): void;
  /** Keeps `command` as the setup command of the repository at `root`. */
  useSetup(project: Project, root: string, command: string): void;
  /** Runs the repository's setup command again. */
  retrySetup(project: Project, root: string): void;
  /** Opens the project's settings at its repositories. */
  editSetup(): void;
}

/** What Ready to work draws: the folders, accounts and setup, and what is in place. */
export interface ReadyState {
  project: Project;
  found: ProjectWorkspace | undefined;
  shared?: SharedFolderState | undefined;
  sharedFailed?: string | undefined;
  /** What stops a run or a build beyond the folders. */
  agentProblems?: readonly AgentProblem[] | undefined;
  /** What is in place: the accounts used, what the repositories bring. */
  notes?: readonly ReadyNote[] | undefined;
  /** Repositories whose setup command runs now (**Retry** was pressed). */
  setupBusy?: readonly string[] | undefined;
}

function fix(
  problem: ReadyProblem,
  project: Project,
  actions: ReadyActions,
): HTMLElement {
  const text = el('span', { className: 'workspace-ready-text' });
  let action: HTMLButtonElement;
  let second: HTMLButtonElement | undefined;
  switch (problem.kind) {
    case 'archived':
      text.textContent =
        'This project is archived, so agents can’t start runs in it.';
      action = button('Restore project', () => actions.restore(project));
      break;
    case 'noFolder':
      text.textContent =
        'Agents need a folder to work in: link one, or give the project a shared folder.';
      action = button('Link a folder…', () => actions.linkFolders(project));
      second = button('Choose a shared folder…', () =>
        actions.chooseShared(project),
      );
      break;
    case 'sharedMissing':
      text.textContent = `The shared folder ${problem.path} wasn’t found.`;
      action = button('Make it again', () => actions.remakeShared(project));
      break;
    case 'folderMissing': {
      text.textContent = `The folder ${problem.path} wasn’t found.`;
      const [find, again] = repairButtons(project, problem.path, actions);
      action = find;
      second = again;
      break;
    }
  }
  const key = `fix:${problem.kind}:${'path' in problem ? problem.path : ''}`;
  action.className = 'small';
  action.dataset['focusKey'] = key;
  if (!second)
    return el('li', { className: 'workspace-ready-item' }, text, action);
  second.className = 'small';
  second.dataset['focusKey'] = `${key}:second`;
  return el(
    'li',
    { className: 'workspace-ready-item' },
    text,
    el('span', { className: 'workspace-ready-actions' }, action, second),
  );
}

/** The end of a setup command's output the block shows; the host keeps more. */
const OUTPUT_SHOWN_CHARS = 1_500;

/** A fix for an account or a setup command, with its output when it failed. */
function agentFix(
  problem: AgentProblem,
  project: Project,
  busy: readonly string[],
  actions: ReadyActions,
): HTMLElement {
  const text = el('span', { className: 'workspace-ready-text' });
  const key = `fix:${problem.kind}:${'root' in problem ? problem.root : problem.connection}`;
  let first: HTMLButtonElement;
  let second: HTMLButtonElement | undefined;
  switch (problem.kind) {
    case 'agentOut':
      text.textContent = problem.why;
      first = button('Sign in', () => actions.signInAgent(problem.connection), {
        title: `Open ${problem.name}’s row in Settings`,
      });
      first.setAttribute('aria-label', `Sign in to ${problem.name}`);
      break;
    case 'setupMissing':
      text.textContent = `${problem.name} has a ${problem.file} but no setup command, so each run’s copy would start without its dependencies.`;
      first = button(
        `Use “${problem.command}”`,
        () => actions.useSetup(project, problem.root, problem.command),
        { title: 'Keep it as the repository’s setup command' },
      );
      second = button('Edit in settings', () => actions.editSetup());
      break;
    case 'setupFailed': {
      const running = busy.includes(problem.root);
      text.textContent = `Setting up ${problem.name} with “${problem.command}” failed.`;
      first = button(running ? 'Running setup…' : 'Retry', () => {
        if (!running) actions.retrySetup(project, problem.root);
      });
      // A busy button keeps the keyboard: it is not disabled.
      if (running) first.setAttribute('aria-disabled', 'true');
      first.setAttribute('aria-label', `Retry setting up ${problem.name}`);
      second = button('Edit in settings', () => actions.editSetup());
      const tail = problem.output.trim().slice(-OUTPUT_SHOWN_CHARS);
      if (tail)
        text.append(
          el(
            'details',
            { className: 'workspace-ready-output' },
            el('summary', { textContent: 'What it printed' }),
            el('pre', { textContent: tail }),
          ),
        );
      break;
    }
  }
  first.className = 'small';
  first.dataset['focusKey'] = key;
  if (!second)
    return el('li', { className: 'workspace-ready-item' }, text, first);
  second.className = 'small';
  second.dataset['focusKey'] = `${key}:second`;
  return el(
    'li',
    { className: 'workspace-ready-item' },
    text,
    el('span', { className: 'workspace-ready-actions' }, first, second),
  );
}

/** A line of what is in place, with a tick. */
function note({ key, text, title }: ReadyNote): HTMLElement {
  const line = el(
    'li',
    { className: 'workspace-ready-note' },
    icon('check'),
    el('span', { className: 'workspace-ready-text', textContent: text }),
  );
  line.dataset['key'] = key;
  if (title) line.title = title;
  return line;
}

/**
 * **Ready to work**: what stops agents from working here, each with its
 * fix, and what is in place (the accounts runs use, what the repositories
 * bring). Undefined when there is nothing to say yet.
 */
export function readyBlock(
  state: ReadyState,
  actions: ReadyActions,
): HTMLElement | undefined {
  const { project, found, shared, sharedFailed } = state;
  const problems = readyProblems(
    project,
    found,
    shared,
    sharedFailed !== undefined,
  );
  const agent = state.agentProblems ?? [];
  const notes = state.notes ?? [];
  const count = problems.length + agent.length;
  if (count === 0 && notes.length === 0) return undefined;
  const title = el('h3', {
    textContent:
      count === 0
        ? 'Ready to work'
        : `Ready to work: ${plural(count, 'thing')} left`,
  });
  title.id = 'workspace-ready-title';
  const list = el('ul');
  list.setAttribute('aria-labelledby', title.id);
  list.append(
    ...problems.map((problem) => fix(problem, project, actions)),
    ...agent.map((problem) =>
      agentFix(problem, project, state.setupBusy ?? [], actions),
    ),
    // An archived project isn't ready for anything else to matter.
    ...(isArchived(project) ? [] : notes.map(note)),
  );
  return el('div', { className: 'workspace-ready' }, title, list);
}

/**
 * **Find it…** and, for a folder Ariadne cloned (so its address is
 * known), **Clone again…**, for a linked folder that is not on this
 * computer. Each names the folder for a screen reader.
 */
export function repairButtons(
  project: Project,
  path: string,
  actions: ReadyActions,
): [HTMLButtonElement, HTMLButtonElement | undefined] {
  const name = folderName(path);
  const find = button('Find it…', () => actions.findFolder(project, path), {
    title: 'Pick where the folder is now: the link moves there',
  });
  find.setAttribute('aria-label', `Find ${name}`);
  const folder = project.folders.find((each) => each.path === path);
  if (!folder?.cloned) return [find, undefined];
  const again = button(
    'Clone again…',
    () => actions.cloneAgain(project, folder, again),
    { title: 'Clone it again from the address it came from' },
  );
  again.setAttribute('aria-label', `Clone ${name} again`);
  return [find, again];
}
