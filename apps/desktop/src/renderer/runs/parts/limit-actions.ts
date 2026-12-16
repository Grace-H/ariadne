import {
  isRunLive,
  type AgentRun,
  type ConnectionId,
} from '@ariadne/contracts';
import {
  checkConnectionsUnlessRecent,
  statusOf,
} from '../../connection-checks.ts';
import { nameOf } from '../../connection-names.ts';
import { outOf } from '../../connection-out.ts';
import { button, el } from '../../dom.ts';
import { identitySetup } from '../../identities/identity-setup.ts';
import { createMenuButton } from '../../menu-button.ts';
import {
  continueTargets,
  type ContinueTarget,
} from '../state/continue-targets.ts';
import type { RunsContext } from './context.ts';

/*
 * What a run its plan's limit stopped offers (#1052, #1053): **Resume now**,
 * **Continue on…** another tool or account, and **Stop waiting** (the
 * header's Stop button). The header, the row menu and Ctrl+K share these.
 */

/** Whether `run` waits for its plan's limit, so it can resume now. */
export const canResume = (run: Pick<AgentRun, 'status'>) =>
  run.status === 'limited';

/** Whether `run` can continue on another tool: ended, here, not settled. */
export function canContinue(
  run: Pick<AgentRun, 'status' | 'where' | 'review'>,
): boolean {
  return (
    run.where === 'computer' &&
    !isRunLive(run.status) &&
    run.status !== 'queued' &&
    run.status !== 'cloud' &&
    run.review !== 'accepted' &&
    run.review !== 'discarded'
  );
}

/** The run's Continue on… choices as the window knows things now. */
export function targetsOf(run: AgentRun): ContinueTarget[] {
  return continueTargets(run, {
    setup: identitySetup(),
    nameOf,
    isOut: (id) => outOf(id) !== undefined,
    statusOf,
  });
}

/** Asks the host to resume `id` now. */
export function resumeRun(
  context: RunsContext,
  id: string,
  runChanged: (run: AgentRun) => void,
): Promise<void> {
  return context.api
    .call('runs.resumeNow', { id })
    .then(runChanged)
    .catch(context.onError);
}

/** Asks the host to continue `id` on `connection`. */
export function continueRun(
  context: RunsContext,
  id: string,
  connection: ConnectionId,
  runChanged: (run: AgentRun) => void,
): Promise<void> {
  return context.api
    .call('runs.continueOn', { id, connection })
    .then(runChanged)
    .catch(context.onError);
}

export interface LimitActions {
  /** Resume now and Continue on…, with its menu. */
  readonly element: HTMLElement;
  render(run: AgentRun): void;
  setConnected(): void;
  /** For Ctrl+K: each false when the shown run can't do it now. */
  openContinue(): boolean;
  resume(): boolean;
  stopWaiting(): boolean;
}

/** The header's Resume now and Continue on… for the shown run. */
export function createLimitActions(
  context: RunsContext,
  runChanged: (run: AgentRun) => void,
): LimitActions {
  let shown: AgentRun | undefined;
  const busy = (control: HTMLButtonElement, work: Promise<void>) => {
    control.disabled = true;
    void work.finally(() => (control.disabled = !context.connected));
  };
  const resume = button(
    'Resume now',
    () => shown && busy(resume, resumeRun(context, shown.id, runChanged)),
    { className: 'small run-resume' },
  );
  const more = button('Continue on…', () => {}, {
    className: 'small run-continue-on',
  });
  // The menu leaves out tools found missing or signed out: look on the way.
  const look = () =>
    void checkConnectionsUnlessRecent(context.api).catch(() => {});
  more.addEventListener('pointerenter', look);
  more.addEventListener('focus', look);
  const menu = el('div', { className: 'menu run-continue-menu' });
  menu.id = 'run-continue-menu';
  createMenuButton<ContinueTarget & { none?: true }>({
    button: more,
    menu,
    label: 'Continue on',
    floating: true,
    choices: () => {
      const targets = shown ? targetsOf(shown) : [];
      return targets.length > 0
        ? targets
        : [
            {
              label: 'No other tool has room now',
              connection: 'claude',
              none: true,
            },
          ];
    },
    choose: (target) => {
      const run = shown;
      if (!run || target.none) return;
      busy(more, continueRun(context, run.id, target.connection, runChanged));
    },
  });
  const element = el(
    'div',
    { className: 'run-limit-actions' },
    resume,
    more,
    menu,
  );
  return {
    element,
    render(run) {
      shown = run;
      const focused = document.activeElement === resume;
      resume.hidden = !canResume(run);
      more.hidden = !canContinue(run);
      element.hidden = resume.hidden && more.hidden;
      // Resume now went with the wait: focus stays in the header (Stop).
      if (focused && resume.hidden)
        (more.hidden
          ? element
              .closest('.run-head')
              ?.querySelector<HTMLElement>('.run-stop:not([hidden])')
          : more
        )?.focus();
    },
    setConnected() {
      resume.disabled = more.disabled = !context.connected;
    },
    openContinue() {
      if (more.hidden || more.disabled) return false;
      more.focus();
      more.click();
      return true;
    },
    resume() {
      if (resume.hidden || resume.disabled) return false;
      resume.click();
      return true;
    },
    stopWaiting() {
      const run = shown;
      if (!run || !canResume(run) || !context.connected) return false;
      void context.api
        .call('runs.stop', { id: run.id })
        .then(runChanged)
        .catch(context.onError);
      return true;
    },
  };
}
