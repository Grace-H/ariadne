import {
  blocksRetry,
  type ConnectionId,
  type SignInProblemKind,
} from '@ariadne/contracts';
import {
  connectionWords,
  copilotVerifiedAfter,
  lastCheckStarted,
  statusOf,
} from './connection-checks.ts';
import { nameOf } from './connection-names.ts';
import { button } from './dom.ts';

/**
 * How a sign-in problem reads wherever it shows (an answer, a run, the new
 * run form): one line in plain words with the one action that fixes it, and
 * where it stands by the checks since it came.
 */

/** Where Claude's plan is managed, for a plan that doesn't cover a question. */
export const CLAUDE_PLAN_URL = 'https://claude.ai/settings/billing';

export interface SignInLineOptions {
  /** Shows connection `id`'s row in Settings, on its Sign in button if it has one. */
  openConnection(id: ConnectionId): void;
  /** Opens a link; here only a web page, in a browser tab. */
  open(target: { kind: 'web'; url: string }): void;
  /** Words the next step as a reply to a run, not a Retry of an answer. */
  reply?: boolean;
}

/**
 * Where an answer's problem stands, by the checks since it came:
 * - `unchecked`: no check has started since, so none can say;
 * - `problem`: a check since says the connection still can't answer;
 * - `fixed`: a check said so, and a later one that it works now;
 * - `unsure`: the first check since already said it works, though the tool
 *   refused the answer (a sign-in that ended, the window's check out of date).
 * Problems no check can tell (an account, a plan) stay `problem`.
 */
export type Standing = 'unchecked' | 'problem' | 'fixed' | 'unsure';

/** A sign-in problem, and where it stands. */
export interface Problem {
  kind: SignInProblemKind;
  connection: ConnectionId;
  standing: Standing;
}

/**
 * Answers whose connection a check since said can't answer, newest last,
 * so a later check that says it works means it was fixed. A few at most.
 */
const SEEN_PROBLEM: string[] = [];
const SEEN_LIMIT = 20;

function standingOf(key: string, at: string, ready: boolean): Standing {
  if (lastCheckStarted() <= Date.parse(at)) return 'unchecked';
  if (!ready) {
    if (!SEEN_PROBLEM.includes(key)) {
      SEEN_PROBLEM.push(key);
      if (SEEN_PROBLEM.length > SEEN_LIMIT) SEEN_PROBLEM.shift();
    }
    return 'problem';
  }
  return SEEN_PROBLEM.includes(key) ? 'fixed' : 'unsure';
}

/**
 * Where a problem of `kind` on `connection` stands, by the checks since
 * `at`; `key` names the answer or run it came with.
 */
export function standingSince(
  kind: SignInProblemKind,
  connection: ConnectionId,
  key: string,
  at: string,
): Standing {
  if (!blocksRetry(kind)) return 'problem';
  const verified =
    connection !== 'copilot' ||
    statusOf(connection)?.signedIn === true ||
    copilotVerifiedAfter(at);
  return standingOf(
    key,
    at,
    verified && connectionWords(connection).state === 'ready',
  );
}

/** Whether a problem still stops the connection, as far as is known. */
export const stands = (problem: Problem) =>
  problem.standing === 'unchecked' || problem.standing === 'problem';

/** What the line says and the button it offers, for each kind. */
export function wordsFor(
  { kind, connection, standing }: Problem,
  options: SignInLineOptions,
): { text: string; action?: HTMLButtonElement } {
  const name = nameOf(connection);
  const again = options.reply ? 'Reply to go on' : 'Retry to ask again';
  const settings = (label: string, focusKey = 'retry') => {
    const action = button(label, () => options.openConnection(connection), {
      className: 'small',
    });
    // Retry takes its place once fixed, and keeps the keyboard there.
    action.dataset['focusKey'] = focusKey;
    return action;
  };
  if (standing === 'fixed') return { text: `${name} is ready now. ${again}.` };
  if (standing === 'unsure')
    return {
      text: `${name} says it is signed in now. ${again}, or sign in once more if it fails.`,
      action: settings('Sign in', 'sign-in'),
    };
  if (kind === 'signIn')
    return {
      text:
        connection === 'copilot'
          ? `${name} is not signed in. After signing in, press Test in Settings.`
          : `${name} is not signed in.`,
      action: settings('Sign in'),
    };
  if (kind === 'account')
    return {
      text: `This account can't use ${name}. Sign in with another one, then ${options.reply ? 'reply' : 'retry'}.`,
      action: settings('Change account', 'change-account'),
    };
  if (kind === 'apiKey')
    return {
      text: `${name} is set up with an API key, which Ariadne doesn't use. Remove the key and sign in with your subscription.`,
      action: settings('Fix in Settings'),
    };
  if (kind === 'setup')
    return {
      text: `${name} is not using your subscription. Check its setup in Settings.`,
      action: settings('Fix in Settings'),
    };
  const plan = button(
    'Check your plan',
    () => options.open({ kind: 'web', url: CLAUDE_PLAN_URL }),
    { className: 'small' },
  );
  plan.dataset['focusKey'] = 'check-plan';
  return { text: 'Your Claude plan does not cover this.', action: plan };
}
