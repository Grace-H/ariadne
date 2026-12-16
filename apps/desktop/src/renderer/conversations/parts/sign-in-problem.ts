import {
  answerGroups,
  blocksRetry,
  shownAnswer,
  signInProblemOf,
  STOPPED_REPLY_ERROR,
  type AssistantChoice,
  type ConnectionId,
  type ConversationMessage,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../../ipc.ts';
import {
  checkConnections,
  checkConnectionsUnlessRecent,
} from '../../connection-checks.ts';
import { el } from '../../dom.ts';
import {
  standingSince,
  stands,
  wordsFor,
  type Problem,
  type SignInLineOptions,
} from '../../sign-in-line.ts';
import { connectionIn } from '../../identities/identity-setup.ts';
import type { ProjectOf } from './connection-note.ts';

/**
 * An answer that failed because of how its tool signed in (not signed in,
 * an account that can't use it, an API key, a plan that doesn't cover it):
 * one line in plain words with the one action that fixes it, in place of
 * the host's longer words. Retry waits until a check that started after
 * the answer says the connection works again; a sign-in from Settings runs
 * one, and so does the pane when such an answer shows.
 */

export interface SignInProblemOptions extends SignInLineOptions {
  /** The project the conversation's replies sign in as. */
  project?: ProjectOf | undefined;
}

/** The connection an answer came through: the one it names, else the project's. */
export function answerConnection(
  ai: AssistantChoice | null,
  project: ProjectOf | undefined,
): ConnectionId {
  if (ai && 'connection' in ai && ai.connection) return ai.connection;
  const provider = ai?.provider ?? 'claude';
  return provider === 'local' ? 'local' : connectionIn(project?.(), provider);
}

function problemOf(
  answer: ConversationMessage,
  project: ProjectOf | undefined,
): Problem | undefined {
  const kind = signInProblemOf(answer.error);
  if (!kind) return undefined;
  const connection = answerConnection(answer.ai, project);
  const standing = standingSince(
    kind,
    connection,
    `answer-${answer.id}`,
    answer.at,
  );
  return { kind, connection, standing };
}

/** Whether Retry on `answer` can't work until its connection is fixed. */
export function retryWaits(
  answer: ConversationMessage,
  project: ProjectOf | undefined,
): boolean {
  const problem = problemOf(answer, project);
  return !!problem && blocksRetry(problem.kind) && stands(problem);
}

/** The last answer shown, if the open conversation has one. */
function lastShown(
  messages: readonly ConversationMessage[],
): ConversationMessage | undefined {
  const last = answerGroups(messages).at(-1);
  return last && shownAnswer(last.answers);
}

/**
 * The connection whose problem the last answer shown already names, so the
 * note under the model picker doesn't say it a second time.
 */
export function shownProblem(
  messages: readonly ConversationMessage[],
  project: ProjectOf | undefined,
): ConnectionId | undefined {
  const answer = lastShown(messages);
  const problem = answer && problemOf(answer, project);
  return problem && stands(problem) ? problem.connection : undefined;
}

/**
 * Whether the last answer shown holds Retry back until a check runs: the
 * pane checks the connections then, and again when the window comes back.
 */
function waitsOnCheck(
  messages: readonly ConversationMessage[],
  project: ProjectOf | undefined,
): 'unchecked' | 'problem' | undefined {
  const answer = lastShown(messages);
  const problem = answer && problemOf(answer, project);
  if (!problem || !blocksRetry(problem.kind) || !stands(problem)) return;
  return problem.standing === 'unchecked' ? 'unchecked' : 'problem';
}

/** The error under an answer: a sign-in problem's line, or the host's words. */
export function answerError(
  answer: ConversationMessage,
  options: SignInProblemOptions,
): HTMLElement[] {
  if (!answer.error) return [];
  const problem = problemOf(answer, options.project);
  const prefix =
    answer.text.trim() && answer.error !== STOPPED_REPLY_ERROR
      ? 'Stopped before the end. '
      : '';
  if (!problem)
    return [
      el('p', { className: 'chat-error', textContent: prefix + answer.error }),
    ];
  const { text, action } = wordsFor(problem, options);
  const line = el(
    'div',
    { className: 'chat-error chat-sign-in-problem' },
    el('span', { textContent: prefix + text }),
    ...(action ? [action] : []),
  );
  line.dataset['state'] = stands(problem) ? 'problem' : 'fixed';
  return [line];
}

export interface ProblemChecks {
  /** The transcript drew `messages`. */
  drawn(messages: readonly ConversationMessage[]): void;
}

/**
 * Checks the connections when the last answer shown waits on a check: at
 * once for one no check has seen yet, and when the window comes back for
 * one whose problem still stands (the user may have signed in in a
 * terminal). Each such answer asks once, so a failing check doesn't repeat
 * with every redraw. It lives as long as its pane, which is the window's.
 */
export function followProblemChecks(
  api: Pick<AriadneBridge, 'call'>,
  project: ProjectOf | undefined,
): ProblemChecks {
  let shown: readonly ConversationMessage[] = [];
  let asked: number | undefined;
  const ignore = () => {};
  window.addEventListener('focus', () => {
    if (waitsOnCheck(shown, project))
      checkConnectionsUnlessRecent(api).catch(ignore);
  });
  return {
    drawn(messages) {
      shown = messages;
      if (waitsOnCheck(messages, project) !== 'unchecked') return;
      const id = lastShown(messages)?.id;
      if (id === asked) return;
      asked = id;
      checkConnections(api).catch(ignore);
    },
  };
}
