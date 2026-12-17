import { githubCopilot, isRunLive, type AgentRun } from '@ariadne/contracts';
import {
  agentLabel,
  gitLine,
  identityLine,
  needsSignIn,
  runBadge,
  whereLine,
} from '../state/run-text.ts';
import type { RunsContext } from './context.ts';
import {
  connectionSettings,
  onConnectionChecks,
  statusOf,
} from '../../connection-checks.ts';
import { button, el } from '../../dom.ts';
import { runProblemKind } from './run-sign-in.ts';
import { createContinueHere } from './continue-here.ts';
import { cloudAgent } from '../state/cloud-text.ts';
import { antigravityAccount } from '../../identities/antigravity-account.ts';
import {
  hasIdentities,
  onIdentities,
} from '../../identities/identity-setup.ts';
import { createRunLimitLine } from '../../usage/run-limit-line.ts';
import { createRunTold, type RunTold, type RunToldLinks } from './run-told.ts';
import { createUsageLine } from '../../usage/usage-line.ts';
import { createLimitActions, type LimitActions } from './limit-actions.ts';

export interface RunHeader {
  readonly element: HTMLElement;
  render(run: AgentRun): void;
  /** The run is not known yet: says it is on its way. */
  loading(): void;
  failed(): void;
  setConnected(): void;
  /** What it was told; undefined where the window gives no links for it. */
  readonly told: RunTold | undefined;
  /** Resume now and Continue on…, for Ctrl+K. */
  readonly limits: LimitActions;
}

interface RunHeaderOptions {
  context: RunsContext;
  folderNotice: HTMLElement;
  /** Opens a run's task in the task view. */
  openTask?: ((id: string) => void) | undefined;
  /** A task's key and title, if the window knows the task. */
  taskOf?:
    ((id: string) => { key: string; title: string } | undefined) | undefined;
  /** Opens Settings at `target`, such as a connection's row. */
  openSettings?: ((target: string) => void) | undefined;
  /** Opens a web address, such as a cloud run's session. */
  openUrl?: ((url: string) => void) | undefined;
  /** The run the host sent back once stopped. */
  runChanged(run: AgentRun): void;
  /** For What it was told; left out, the header shows none. */
  toldLinks?: RunToldLinks | undefined;
}

/** The shown run's title, agent, folder, tokens, task, status and Stop button. */
export function createRunHeader({
  context,
  folderNotice,
  openTask,
  taskOf,
  openSettings,
  openUrl,
  runChanged,
  toldLinks,
}: RunHeaderOptions): RunHeader {
  const title = el('h2', { className: 'run-title' });
  // Announced as it changes: working, needs your answer, done.
  const status = el('span', { className: 'run-status' });
  status.setAttribute('role', 'status');
  const folder = el('p', { className: 'run-folder' });
  const who = createRunIdentity(openSettings);
  // The tokens it took, by type, as each turn ends.
  const usage = createUsageLine({
    api: context.api,
    kind: 'run',
    className: 'run-folder run-usage',
    detailed: true,
  });
  // A run a plan's usage limit stopped: which one, and when it resets.
  const limit = createRunLimitLine({ api: context.api });
  // A run that stopped because its tool is signed out: where to sign in.
  let signInTarget = '';
  const signIn = button('Sign in…', () => openSettings?.(signInTarget), {
    className: 'small',
  });
  signIn.hidden = true;
  // A cloud run's session on claude.ai or Codex, to watch or steer from any device.
  let cloudUrl = '';
  const openCloud = button('Open in Claude', () => openUrl?.(cloudUrl), {
    className: 'small run-open-cloud',
  });
  openCloud.hidden = true;
  // Its command to go on with the session in a terminal here.
  const continueHere = createContinueHere(context);
  // The task the run is for, opening it in the task view.
  const task = el('button', { type: 'button', className: 'run-task' });
  task.hidden = true;
  task.addEventListener('click', () => {
    const id = task.dataset['taskId'];
    if (id) openTask?.(id);
  });
  const stop = createStop(context, runChanged);
  const limits = createLimitActions(context, runChanged);
  const told = toldLinks && createRunTold(context, toldLinks, runChanged);
  const element = el(
    'header',
    { className: 'run-head' },
    el(
      'div',
      { className: 'run-head-text' },
      title,
      folder,
      folderNotice,
      ...who.lines,
      usage.element,
      limit.element,
      ...(told ? [told.notice] : []),
      task,
      signIn,
      el(
        'div',
        { className: 'run-cloud-actions' },
        openCloud,
        limits.element,
        continueHere.toggle,
        ...(told ? [told.toggle] : []),
      ),
      continueHere.panel,
      ...(told ? [told.panel] : []),
    ),
    status,
    stop,
  );

  return {
    element,
    render(run) {
      title.textContent = run.title;
      folder.textContent = whereLine(run);
      cloudUrl = run.cloudUrl ?? '';
      openCloud.hidden = cloudUrl === '' || !openUrl;
      openCloud.textContent = cloudAgent(run).open;
      continueHere.render(run);
      who.show(run);
      signInTarget = showSignIn(signIn, run, !!openSettings);
      showTask(task, run, { openTask, taskOf });
      told?.render(run);
      usage.show(run.id);
      limit.show(run);
      limits.render(run);
      const badge = runBadge(run);
      status.textContent = badge.text;
      status.className = `run-status ${badge.className}`;
      renderStop(stop, run);
    },
    loading() {
      who.show(undefined);
      title.textContent = 'Loading…';
      status.textContent = '';
    },
    failed() {
      who.show(undefined);
      title.textContent = 'This run could not be loaded.';
    },
    told,
    limits,
    setConnected() {
      told?.setConnected();
      limits.setConnected();
      stop.disabled = !context.connected;
      for (const line of [usage, limit]) if (context.connected) line.refresh();
    },
  };
}

/** Stop, or its words for a queued, cloud or waiting run; hidden otherwise. */
function renderStop(stop: HTMLButtonElement, run: AgentRun): void {
  stop.hidden =
    !isRunLive(run.status) &&
    run.status !== 'queued' &&
    run.status !== 'limited' &&
    run.status !== 'cloud';
  stop.textContent = STOP_LABEL[run.status] ?? 'Stop';
  stop.title = STOP_TITLE[run.status] ?? '';
}

/** What hovering the stop button explains. */
const STOP_TITLE: Partial<Record<AgentRun['status'], string>> = {
  cloud:
    'Stop looking for this run’s work here. The cloud session keeps going until you stop it there.',
  limited:
    'Stop waiting for the plan’s limit. A reply or Continue on… can still go on with it.',
};

/** What the stop button says for runs that are not working. */
const STOP_LABEL: Partial<Record<AgentRun['status'], string>> = {
  queued: 'Remove from queue',
  cloud: 'Stop tracking here',
  limited: 'Stop waiting',
};

/** Stop, Remove from queue or Stop tracking here: ends the shown run. */
function createStop(
  context: RunsContext,
  runChanged: (run: AgentRun) => void,
): HTMLButtonElement {
  const stop = el('button', {
    type: 'button',
    className: 'run-stop',
    textContent: 'Stop',
  });
  stop.addEventListener('click', () => {
    const id = context.selected;
    if (!id) return;
    stop.disabled = true;
    context.api
      .call('runs.stop', { id })
      .then(runChanged)
      .catch(context.onError)
      .finally(() => (stop.disabled = !context.connected));
  });
  return stop;
}

function createRunIdentity(openSettings: RunHeaderOptions['openSettings']) {
  const identity = el('p', {
    className: 'run-folder run-identity',
    hidden: true,
  });
  const git = el('p', { className: 'run-folder run-git', hidden: true });
  const account = antigravityAccount(
    (target) => openSettings?.(target),
    'header',
  );
  let current: AgentRun | undefined;

  function show(run: AgentRun | undefined) {
    current = run;
    const who = run && identityLine(run, statusOf(run.connection)?.account);
    identity.hidden = !who || (!hasIdentities() && !run.identity?.chosen);
    identity.textContent = who ?? '';
    account.show(run?.harness === 'antigravity' ? run.identity?.id : undefined);
    const gitWho = run && gitLine(run);
    git.hidden = !gitWho;
    git.textContent = gitWho ?? '';
  }
  // The account check may finish after the run opens. The header lives as
  // long as the runs view, which is made once per window, so these
  // listeners are never left behind.
  onIdentities(() => show(current));
  onConnectionChecks(() => show(current));
  return { lines: [identity, account.element, git], show };
}

/** The task the run is for, named when the window knows it. */
function showTask(
  task: HTMLElement,
  run: AgentRun,
  { openTask, taskOf }: Pick<RunHeaderOptions, 'openTask' | 'taskOf'>,
): void {
  task.hidden = !run.taskId || !openTask;
  if (!run.taskId) return;
  const known = taskOf?.(run.taskId);
  task.dataset['taskId'] = run.taskId;
  task.textContent = known
    ? `For task ${known.key}: ${known.title || 'Untitled'}`
    : 'Open its task';
}

function showSignIn(
  signIn: HTMLButtonElement,
  run: AgentRun,
  openSettings: boolean,
): string {
  const github =
    githubCopilot(run.connection) &&
    run.status === 'failed' &&
    run.error?.includes('Settings › Identities');
  const signInTarget = github
    ? 'identities'
    : connectionSettings(run.connection);
  signIn.textContent = github ? 'Open Identities' : 'Sign in…';
  // A sign-in problem the run's own line already offers a button for.
  signIn.hidden =
    !openSettings ||
    (!github && (!needsSignIn(run) || runProblemKind(run) !== undefined));
  signIn.setAttribute(
    'aria-label',
    github
      ? 'Open Identities'
      : `Sign in to ${agentLabel({ connection: run.connection, model: null })}${run.identity ? ` for ${run.identity.name}` : ''}`,
  );
  return signInTarget;
}
