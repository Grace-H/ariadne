import type { AgentRun, SignInProblemKind } from '@ariadne/contracts';
import {
  githubCopilot,
  blocksRetry,
  signInProblemOf,
} from '@ariadne/contracts';
import {
  checkConnections,
  checkConnectionsUnlessRecent,
  connectionSettings,
  onConnectionChecks,
} from '../../connection-checks.ts';
import {
  CLAUDE_PLAN_URL,
  standingSince,
  stands,
  wordsFor,
  type Problem,
} from '../../sign-in-line.ts';
import { el } from '../../dom.ts';
import type { RunsContext } from './context.ts';

/**
 * A run that stopped because of how its tool signed in (not signed in, an
 * account that can't use it, an API key, a plan that doesn't cover it): one
 * line in plain words with the one action that fixes it, the same as the
 * assistant shows, in place of the host's longer words. Replying waits until
 * a connection check that started after the run stopped says it works again.
 */

/** Written before a name was given: `Working as Ada: Claude Code is not…`. */
const WORKING_AS = /^Working as [^:]+: /;
/** Said for a connection the user added, which signs in from Settings. */
const ADDED_CONNECTION = /^.+ is not signed in to .+ on this connection\./;

/** The sign-in problem a failed run stopped on, if it was one. */
export function runProblemKind(
  run: Pick<AgentRun, 'status' | 'error'>,
): SignInProblemKind | undefined {
  if (run.status !== 'failed' || !run.error) return undefined;
  const error = run.error.replace(WORKING_AS, '');
  return (
    signInProblemOf(error) ??
    (ADDED_CONNECTION.test(error) ? 'signIn' : undefined)
  );
}

function problemOf(run: AgentRun): Problem | undefined {
  if (githubCopilot(run.connection)) return undefined;
  const kind = runProblemKind(run);
  if (!kind) return undefined;
  const { connection } = run;
  return {
    kind,
    connection,
    standing: standingSince(
      kind,
      connection,
      `run-${run.id}`,
      run.endedAt ?? run.updatedAt,
    ),
  };
}

/** Whether a reply to `run` can't work until its connection is fixed. */
export function replyWaits(run: AgentRun): boolean {
  const problem = problemOf(run);
  return !!problem && blocksRetry(problem.kind) && stands(problem);
}

export interface RunSignIn {
  /** The run's error: its words, or the sign-in problem's line with its action. */
  readonly element: HTMLElement;
  render(run: AgentRun): void;
  /** The host came back: a check that couldn't run is asked for again. */
  reconnected(): void;
}

interface RunSignInOptions {
  context: Pick<RunsContext, 'api' | 'selected' | 'list'>;
  /** Opens Settings at `target`, such as a connection's row. */
  openSettings?: ((target: string) => void) | undefined;
  openUrl?: ((url: string) => void) | undefined;
  /** A check answered: the run shown may be fixed or still stopped. */
  checked(run: AgentRun): void;
  /** Where the keyboard goes when the button it was on is gone. */
  focusReply(): void;
}

/**
 * Made once, with the pane. It checks the connections when the run shown
 * stopped on a sign-in problem no check has seen yet, and when the window
 * comes back while that problem stands (the user may have signed in in a
 * terminal).
 */
export function createRunSignIn({
  context,
  openSettings,
  openUrl,
  checked,
  focusReply,
}: RunSignInOptions): RunSignIn {
  const element = el('div', { className: 'run-error' });
  element.setAttribute('role', 'status');
  let asked: string | undefined;
  const ignore = () => {};
  const shown = () => context.list.get(context.selected ?? '');

  onConnectionChecks(() => {
    const run = shown();
    if (run && runProblemKind(run)) checked(run);
  });
  window.addEventListener('focus', () => {
    const run = shown();
    if (run && replyWaits(run))
      checkConnectionsUnlessRecent(context.api).catch(ignore);
  });

  return {
    element,
    reconnected() {
      asked = undefined;
      const run = shown();
      if (run) checked(run);
    },
    render(run) {
      element.hidden = !run.error;
      const problem = problemOf(run);
      if (!problem) {
        delete element.dataset['state'];
        delete element.dataset['text'];
        element.classList.remove('chat-sign-in-problem');
        if (element.textContent !== (run.error ?? ''))
          element.textContent = run.error ?? '';
        return;
      }
      // A run no check has seen: ask once, so a fix shows without a visit.
      if (problem.standing === 'unchecked' && asked !== run.id) {
        asked = run.id;
        checkConnections(context.api).catch(ignore);
      }
      const { text, action } = wordsFor(problem, {
        openConnection: () =>
          openSettings?.(connectionSettings(run.connection)),
        reply: true,
        open: ({ url }) => {
          if (url === CLAUDE_PLAN_URL) openUrl?.(url);
        },
      });
      element.classList.add('chat-sign-in-problem');
      const state = stands(problem) ? 'problem' : 'fixed';
      // Redrawn only when it says something else, not under a press.
      if (
        element.dataset['state'] === state &&
        element.dataset['text'] === text
      )
        return;
      element.dataset['state'] = state;
      element.dataset['text'] = text;
      const hadFocus = element.contains(document.activeElement);
      element.replaceChildren(
        el('span', { textContent: text }),
        ...(action ? [action] : []),
      );
      if (hadFocus) (action ?? { focus: focusReply }).focus();
    },
  };
}
