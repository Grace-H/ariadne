import {
  runPictureProblem,
  RUN_HARNESSES,
  RunPermissionMode,
  type AgentRun,
  type RpcInput,
  type RunWhere,
} from '@ariadne/contracts';
import { PERMISSION_MODE_LABEL } from '../state/run-text.ts';
import type { RunsContext } from './context.ts';
import { el } from '../../dom.ts';
import { labelled } from '../../picker/choices.ts';
import { createPicker } from '../../picker/picker.ts';
import { createRunPictures } from './run-pictures.ts';
import { createAgentChoice } from './agent-choice.ts';
import { createAgentSignIn } from './agent-sign-in.ts';
import { antigravityAccount } from '../../identities/antigravity-account.ts';
import {
  connectionIn,
  identityOf,
  onIdentities,
} from '../../identities/identity-setup.ts';
import { createAlsoChoice } from './also-choice.ts';
import { createCloudChoice } from './cloud-choice.ts';
import { createFormDefaults } from './form-defaults.ts';
import { createFormTask, type TaskLink } from './form-task.ts';
import { createProjectChoice, field } from './project-choice.ts';
import { createPromptTools } from './prompt-tools.ts';
import { latestAnswer } from '../../latest-answer.ts';

/** A new run to fill in, such as one for a task. */
export interface NewRunDraft {
  projectId: string;
  /** The task the run is for; the run links to it. */
  task?: TaskLink;
  prompt: string;
  /**
   * A longer prompt that arrives later, such as one with the task's
   * description. It replaces `prompt` unless the user has changed it.
   */
  fullPrompt?: Promise<string | undefined>;
}

export interface NewRunForm {
  readonly element: HTMLElement;
  /** Fills the form in; the view is visible or about to be. */
  fill(draft: NewRunDraft): void;
  /** Redraws the project and folder choices. */
  render(): void;
  /** New run pressed: a form filled in for a task starts over empty. */
  startOver(): void;
  focus(): void;
  /** Redraws the choices, once the user has left the form. */
  projectsChanged(): void;
  /** Loads the chosen agent's models. */
  load(): void;
  setConnected(): void;
  /** The view is left: drops answers on their way. */
  cancel(): void;
}

interface NewRunFormOptions {
  context: RunsContext;
  /** Opens the projects list, to link a folder. */
  editProjects: () => void;
  /** Opens a section of Settings, such as `agents` for the queue's limit. */
  openSettings: (target: string) => void;
  /** A run started from the form; `queued` when it went to the queue. */
  started(run: AgentRun, queued: boolean): void;
}

function applyProject(parts: ReturnType<typeof layout>): void {
  parts.defaults.apply();
  parts.agent.rename();
  parts.also.rename();
  parts.askCloud();
}

/** The form that starts a run, or adds one to the queue. */
export function createNewRunForm({
  context,
  editProjects,
  openSettings,
  started,
}: NewRunFormOptions): NewRunForm {
  const parts = layout(context, { editProjects, openSettings });
  const { element, choice, promptInput } = parts;
  const { startButton, queueButton, task, agent, also, cloud } = parts;
  const pictures = createRunPictures(promptInput, element, renderButtons);
  parts.prompts.field.append(pictures.element);
  const picturesReady = () =>
    pictures.ready(
      runPictureProblem(agent.harness, cloud.where, also.agent?.harness),
    );
  /** Dropped whenever the form is filled in or cleared. */
  const fills = latestAnswer();
  let starting = false;

  function render(): void {
    choice.render();
    applyProject(parts);
    renderState();
  }

  function renderState(): void {
    parts.noFolders.hidden = choice.any;
    renderButtons();
  }

  function renderButtons(): void {
    startButton.disabled =
      !picturesReady() || starting || !context.connected || !choice.ready;
    queueButton.disabled = startButton.disabled;
    showPairButtons(parts, parts.defaults.queueFirst());
    showCloudFields(parts);
    showWhy(parts);
    parts.prompts.render();
  }
  for (const part of [also, parts.signIn, cloud]) part.onChange(renderButtons);

  async function start(asked: boolean): Promise<void> {
    const prompt = promptInput.value.trim();
    const { projectId } = choice;
    const [forTask, where] = [task.value, cloud.where];
    // Ctrl+Enter with a second agent queues both: they never start at once.
    const queue = where === 'computer' && (asked || also.agent !== undefined);
    if (!prompt || !projectId || startButton.disabled) return;
    const sent = pictures.values();
    const identityId = choice.worksAs.select.value;
    starting = true;
    startButton.disabled = true;
    queueButton.disabled = true;
    try {
      if (where === 'cloud' && !(await cloud.allowed(projectId))) return;
      // A description arriving now must not refill the form being sent.
      fills.drop();
      const run = await context.api.call('runs.start', {
        ...startParams(parts, { projectId, prompt, queue, where }),
        ...(identityId ? { identityId } : {}),
        ...(sent.length ? { pictures: sent } : {}),
      });
      pictures.clear(sent);
      clearSent(parts, prompt, identityId, forTask);
      started(run, queue);
    } finally {
      starting = false;
      renderButtons();
    }
  }

  onSubmit(parts, (queue) => void start(queue).catch(context.onError));
  task.onRemove(() => promptInput.focus());

  return {
    element,
    fill(draft) {
      const mine = fills.ask();
      task.set(draft.task);
      // An empty draft (from a project's home) keeps what the user typed.
      if (draft.prompt || draft.projectId !== choice.projectId)
        pictures.clear();
      if (draft.prompt) promptInput.value = draft.prompt;
      choice.worksAs.set();
      choice.pick(draft.projectId);
      applyProject(parts);
      renderState();
      void draft.fullPrompt?.then(
        (full) => {
          // Only over what the view put there: never over the user's typing.
          if (
            full !== undefined &&
            !mine.stale() &&
            promptInput.value === draft.prompt
          )
            promptInput.value = full;
        },
        () => {},
      );
    },
    render,
    startOver() {
      choice.worksAs.set();
      if (context.selected !== undefined || !task.value) return;
      fills.drop();
      task.set(undefined);
      promptInput.value = '';
      pictures.clear();
      renderButtons();
    },
    focus() {
      promptInput.focus();
    },
    projectsChanged: deferProjectChanges(element, context, render),
    load() {
      parts.signIn.check();
      agent.load();
      also.load();
      parts.askCloud();
    },
    setConnected: renderButtons,
    cancel() {
      agent.cancel();
      also.cancel();
      cloud.cancel();
    },
  };
}

function deferProjectChanges(
  element: HTMLElement,
  context: RunsContext,
  render: () => void,
) {
  /** Projects changed while the user was in the form: redraw on leaving. */
  let renderLater = false;
  element.addEventListener('focusout', (event) => {
    if (!renderLater || element.contains(event.relatedTarget as Node | null))
      return;
    renderLater = false;
    if (context.selected === undefined) render();
  });

  return () => {
    if (
      context.selected === undefined &&
      !element.contains(document.activeElement)
    )
      render();
    else renderLater = true;
  };
}

function clearSent(
  { choice, promptInput, task }: ReturnType<typeof layout>,
  prompt: string,
  identityId: string,
  forTask: ReturnType<typeof layout>['task']['value'],
): void {
  // Clear only what was sent; the user may have changed it meanwhile.
  if (promptInput.value.trim() === prompt) {
    promptInput.value = '';
    if (identityId && choice.worksAs.select.value === identityId) {
      choice.worksAs.set();
      choice.worksAs.select.dispatchEvent(new Event('change'));
    }
    if (task.value === forTask) task.set(undefined);
  }
}

/** What `runs.start` gets from the form. */
function startParams(
  { choice, task, agent, also, modeSelect }: ReturnType<typeof layout>,
  {
    projectId,
    prompt,
    queue,
    where,
  }: { projectId: string; prompt: string; queue: boolean; where: RunWhere },
): RpcInput<'runs.start'> {
  const { folder } = choice;
  if (where === 'cloud')
    return {
      projectId,
      prompt,
      harness: agent.harness,
      where,
      ...(folder === undefined ? {} : { folder }),
      ...(task.value ? { taskId: task.value.id } : {}),
    };
  const second = also.agent;
  return {
    projectId,
    prompt,
    harness: agent.harness,
    ...(agent.model === undefined ? {} : { model: agent.model }),
    permissionMode: RunPermissionMode.parse(modeSelect.value),
    ...(folder === undefined ? {} : { folder }),
    ...(task.value ? { taskId: task.value.id } : {}),
    ...(queue ? { queue: true } : {}),
    ...(second ? { alsoRun: second } : {}),
  };
}

/** Start and Add to queue say why they would fail, when the agent is signed out. */
function showWhy({
  signIn,
  startButton,
  queueButton,
}: Pick<ReturnType<typeof layout>, 'signIn' | 'startButton' | 'queueButton'>) {
  const why = signIn.why();
  for (const button of [startButton, queueButton]) {
    button.title = why ?? '';
    if (why) button.setAttribute('aria-describedby', signIn.element.id);
    else button.removeAttribute('aria-describedby');
  }
}

/** Two agents only go through the queue, each on a branch of its own. */
function showPairButtons(
  {
    also,
    startButton,
    queueButton,
  }: Pick<ReturnType<typeof layout>, 'also' | 'startButton' | 'queueButton'>,
  /** The project's runs join the queue unless the user starts one now. */
  queueFirst: boolean,
) {
  const paired = also.agent !== undefined;
  startButton.hidden = paired;
  queueButton.hidden = false;
  // The main button, Ctrl+Enter's, is the project's way; the other is beside it.
  const first = queueFirst && !paired;
  startButton.textContent = first ? 'Add to queue' : 'Start';
  queueButton.textContent = paired
    ? 'Add both to queue'
    : first
      ? 'Start now'
      : 'Add to queue';
  queueButton.classList.toggle('primary', paired);
}

/**
 * A cloud run starts at once, and its cloud (claude.ai, Codex Cloud) picks
 * its model and permissions: those fields, the second agent and the queue
 * step aside.
 */
function showCloudFields({
  cloud,
  queueButton,
  startButton,
  also,
  agentModel,
  permissions,
  queueHint,
}: Pick<
  ReturnType<typeof layout>,
  | 'cloud'
  | 'queueButton'
  | 'startButton'
  | 'also'
  | 'agentModel'
  | 'permissions'
  | 'queueHint'
>): void {
  const inCloud = cloud.where === 'cloud';
  for (const part of [also.element, agentModel, permissions, queueHint])
    part.hidden = inCloud;
  if (!inCloud) return;
  queueButton.hidden = true;
  startButton.hidden = false;
  startButton.textContent = 'Start in the cloud';
}

/**
 * Starts on Start or Ctrl+Enter in the prompt and queues on Add to queue,
 * or the other way round in a project whose runs join the queue by default.
 */
function onSubmit(
  parts: Pick<
    ReturnType<typeof layout>,
    'element' | 'promptInput' | 'queueButton' | 'defaults'
  >,
  submit: (queue: boolean) => void,
): void {
  const queueFirst = () => parts.defaults.queueFirst();
  // The second button does what the main one does not.
  parts.queueButton.addEventListener('click', () => submit(!queueFirst()));
  parts.element.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(queueFirst());
  });
  parts.promptInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submit(queueFirst());
    }
  });
}

/**
 * The form's fields, made once. Each agent is named by the connection the
 * run's identity picks.
 */
function layout(
  context: RunsContext,
  links: Pick<NewRunFormOptions, 'editProjects' | 'openSettings'>,
) {
  const choice = createProjectChoice(context);
  const modeSelect = createPicker({
    className: 'field new-run-mode',
    choices: labelled(RunPermissionMode.options, PERMISSION_MODE_LABEL),
    value: 'acceptEdits',
  });
  const { agent, also, cloud, askCloud, account } = agentFields(
    context,
    choice,
    links.openSettings,
  );
  const defaults = createFormDefaults(context, { choice, agent, modeSelect });
  const signIn = agentSignIn(context, choice, agent, links.openSettings);
  const promptInput = el('textarea', {
    className: 'field new-run-prompt',
    rows: 6,
  });
  const describe = (name: string) => {
    promptInput.placeholder = `What should ${name} do? (Ctrl+Enter to start)`;
  };
  describe(RUN_HARNESSES[agent.harness].name);
  agent.onChange(describe);
  const startButton = el('button', {
    type: 'submit',
    className: 'new-run-start primary',
    textContent: 'Start',
  });
  const queueButton = el('button', {
    type: 'button',
    className: 'new-run-queue',
    textContent: 'Add to queue',
  });
  const noFolders = el(
    'p',
    { className: 'hint new-run-none' },
    'Agents work in a folder linked to a project. ',
    el('button', {
      type: 'button',
      className: 'new-run-link',
      textContent: 'Link a folder',
      onclick: () => links.editProjects(),
    }),
  );
  const task = createFormTask();
  choice.onChange(() => {
    // A run in another project would not show with the task.
    if (task.value && task.value.projectId !== choice.projectId)
      task.set(undefined);
    prompts.render();
  });
  const agentModel = field('Model', agent.modelSelect);
  const permissions = field('Permissions', modeSelect);
  const queueHint = el(
    'p',
    { className: 'hint new-run-queue-hint' },
    'A queued run waits its turn, then works on a new Git branch in its own copy of the folder, so you can review its changes later. ',
    el('button', {
      type: 'button',
      className: 'new-run-link',
      textContent: 'How many run at a time',
      onclick: () => links.openSettings('agents'),
    }),
  );
  const prompts = createPromptTools(
    context,
    promptInput,
    () => choice.projectId,
  );
  const element = el(
    'form',
    { className: 'new-run' },
    el('h2', { textContent: 'New run' }),
    agent.hint,
    signIn.element,
    noFolders,
    task.element,
    ...choice.fields,
    el(
      'div',
      { className: 'new-run-agent' },
      field('Agent', agent.harnessSelect),
      agentModel,
    ),
    account.element,
    cloud.element,
    also.element,
    permissions,
    prompts.field,
    el('div', { className: 'new-run-actions' }, queueButton, startButton),
    queueHint,
    cloud.dialog,
  );
  return {
    element,
    choice,
    defaults,
    modeSelect,
    promptInput,
    startButton,
    queueButton,
    noFolders,
    task,
    agent,
    signIn,
    also,
    cloud,
    askCloud,
    agentModel,
    permissions,
    queueHint,
    prompts,
  };
}

function agentFields(
  context: RunsContext,
  choice: ReturnType<typeof createProjectChoice>,
  openSettings: NewRunFormOptions['openSettings'],
) {
  const agent = createAgentChoice(context, choice);
  const also = createAlsoChoice(context, choice);
  const cloud = createCloudChoice(context, () => choice.worksAs.select.value);
  const askCloud = () =>
    cloud.update(agent.harness, choice.projectId, choice.folder);
  for (const part of [agent, choice]) part.onChange(askCloud);

  const account = antigravityAccount(openSettings, 'form');
  function showAccount() {
    const shared =
      agent.harness === 'antigravity' ||
      (cloud.where === 'computer' && also.agent?.harness === 'antigravity');
    account.show(shared ? identityOf(choice.account)?.id : undefined);
  }
  // The Where choice refreshes on every change of agent or project.
  cloud.onChange(showAccount);
  also.onChange(showAccount);
  // The form is made once per runs view, which lives as long as the window.
  choice.worksAs.select.addEventListener('change', showAccount);
  onIdentities(showAccount);
  return { agent, also, cloud, askCloud, account };
}

/** The warning for the chosen agent, which follows the agent and the project. */
function agentSignIn(
  context: RunsContext,
  choice: ReturnType<typeof createProjectChoice>,
  agent: ReturnType<typeof createAgentChoice>,
  openSettings: (target: string) => void,
) {
  const signIn = createAgentSignIn({
    context,
    connection: () => connectionIn(choice.account, agent.harness),
    openSettings,
  });
  agent.onChange(() => signIn.show());
  choice.onChange(() => signIn.show());
  choice.worksAs.select.addEventListener('change', () => signIn.show());
  return signIn;
}
