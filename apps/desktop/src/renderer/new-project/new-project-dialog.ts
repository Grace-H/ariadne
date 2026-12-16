import type { Project } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button, el, uniqueId } from '../dom.ts';
import { hasIdentities } from '../identities/identity-setup.ts';
import {
  announcingLine,
  cancelsOnEscapeOrOutside,
  modalDialog,
  setOthersInert,
} from '../modal.ts';
import { DEFAULT_KIND } from '../sidebar/kind-picker.ts';
import {
  canCreate,
  createParams,
  stepsFor,
  type Answers,
  type StepId,
} from './answers.ts';
import {
  codeStep,
  identityStep,
  instructionsStep,
  nameStep,
  type StepContext,
  type StepView,
} from './steps.ts';

export interface NewProjectOptions {
  api: Pick<AriadneBridge, 'call' | 'pickFolders'>;
  /** The projects in use: their Instructions can be copied. */
  projects: () => readonly Project[];
  /** Gets the keyboard back when the dialog closes without a project. */
  opener: HTMLElement | null;
  /**
   * The project was made. `clone` says the user chose to clone a repository
   * into it, which is the next thing to show.
   */
  onCreated(project: Project, next: { clone: boolean }): void;
  onError(error: unknown): void;
}

/** The step builders, by id. */
const BUILDERS: Readonly<Record<StepId, (context: StepContext) => StepView>> = {
  name: nameStep,
  code: codeStep,
  identity: identityStep,
  instructions: instructionsStep,
};

/** The dialog's frame: its lines, body, popover layer and buttons, not yet shown. */
function dialogShell(on: { cancel(): void; back(): void; next(): void }) {
  const titleId = uniqueId('new-project-title');
  const title = el('h2', { className: 'dialog-title', id: titleId });
  const where = announcingLine('hint new-project-step', 'status');
  const body = el('div', { className: 'new-project-body' });
  const layer = el('div', { className: 'new-project-layer' });
  const problem = announcingLine('clone-problem', 'alert');
  const back = button('Back', on.back);
  const next = button('Next', on.next, { className: 'primary' });
  const actions = el(
    'div',
    { className: 'dialog-actions' },
    button('Cancel', on.cancel),
    back,
    next,
  );
  const backdrop = modalDialog(
    titleId,
    title,
    where,
    body,
    problem,
    layer,
    actions,
  );
  backdrop.firstElementChild?.classList.add('new-project-dialog');
  return { backdrop, title, where, body, layer, problem, back, next };
}

/** Nothing answered yet: a project of the default kind with no code. */
function freshAnswers(): Answers {
  return {
    name: '',
    icon: '',
    kind: DEFAULT_KIND,
    code: 'none',
    folders: [],
    identityId: '',
    instructionsFrom: '',
  };
}

/**
 * **New project…** (#1084): a short walk-through that asks for a name and
 * icon (with what it starts from), where its code comes from (clone, link a
 * folder, or none), who it works as and where its instructions start, then
 * makes the project and shows its home. Back keeps what was answered;
 * Escape or a click outside cancels; nothing is made until **Create
 * project**.
 */
export function openNewProject(options: NewProjectOptions): {
  close(): void;
} {
  let open = true;
  let busy = false;
  let at = 0;
  const answers = freshAnswers();
  const projects = options.projects();
  const steps = stepsFor({
    identities: hasIdentities(),
    otherProjects: projects.length > 0,
  });
  const shell = dialogShell({
    cancel: () => !busy && close(true),
    back: () => go(at - 1),
    next: () => advance(),
  });
  const { backdrop, title, where, body, layer, problem, back, next } = shell;

  const context: StepContext = {
    answers,
    api: options.api,
    projects,
    layer,
    advance,
    changed: () => {
      // The name that was missing is there now: its reminder goes.
      if (canCreate(answers) && problem.dataset.about === 'name') say('');
      drawButtons();
    },
    onError: options.onError,
  };

  function last(): boolean {
    return at === steps.length - 1;
  }

  function drawButtons(): void {
    back.hidden = at === 0;
    next.textContent = last() ? 'Create project' : 'Next';
    // A project needs a name: the buttons say so rather than doing nothing.
    const missing = !canCreate(answers);
    next.setAttribute('aria-disabled', String(missing || busy));
    next.title = missing ? 'Give the project a name first' : '';
  }

  function go(to: number): void {
    at = Math.max(0, Math.min(steps.length - 1, to));
    say('');
    // A popover of the step left (the icon picker) goes with it.
    layer.replaceChildren();
    const view = BUILDERS[steps[at]!](context);
    title.textContent = view.title;
    where.textContent = `Step ${at + 1} of ${steps.length}`;
    body.replaceChildren(...view.body);
    drawButtons();
    view.focus.focus();
  }

  function advance(): void {
    if (busy) return;
    if (!canCreate(answers)) {
      say('Give the project a name first.', 'name');
      if (at !== 0) go(0);
      else body.querySelector('input')?.focus();
      return;
    }
    if (last()) void create();
    else go(at + 1);
  }

  function say(text: string, about = ''): void {
    problem.dataset.about = about;
    problem.textContent = text;
    problem.hidden = text === '';
  }

  async function create(): Promise<void> {
    busy = true;
    next.textContent = 'Creating…';
    drawButtons();
    try {
      const project = await options.api.call(
        'projects.create',
        createParams(answers),
      );
      close(false);
      options.onCreated(project, { clone: answers.code === 'clone' });
    } catch (error) {
      // Everything typed stays: the user fixes it and tries again.
      busy = false;
      say(
        error instanceof Error
          ? error.message
          : 'Could not create the project.',
      );
      drawButtons();
      next.focus();
    }
  }

  function close(returnFocus: boolean): void {
    if (!open) return;
    open = false;
    setOthersInert(backdrop, false);
    backdrop.remove();
    if (returnFocus && options.opener?.isConnected) options.opener.focus();
  }

  cancelsOnEscapeOrOutside(backdrop, () => !busy && close(true));
  document.body.append(backdrop);
  backdrop.hidden = false;
  setOthersInert(backdrop, true);
  go(0);
  return { close: () => close(true) };
}
