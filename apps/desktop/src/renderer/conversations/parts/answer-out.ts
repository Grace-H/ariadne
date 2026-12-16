import type { ConnectionId, ConversationMessage } from '@ariadne/contracts';
import { nameOf } from '../../connection-names.ts';
import { outOf } from '../../connection-out.ts';
import { button, el } from '../../dom.ts';
import { resetWhen } from '../../usage/reset-time.ts';
import type { AnswerActions } from './answer-bar.ts';
import {
  answerConnection,
  type SignInProblemOptions,
} from './sign-in-problem.ts';

/*
 * An answer that failed because its tool's plan is out of usage (#1053):
 * "Claude Code is out until today 15:40", with **Ask Codex instead**, which
 * asks the next tool in the model menu that has room, and **Retry at
 * 15:40**, which asks again by itself once the plan is back.
 */

/**
 * A Retry at… waiting to ask again, for the one answer it belongs to, with
 * the latest drawing's way to retry. It only asks while that answer still
 * shows: a closed or changed conversation drops it.
 */
let waiting:
  | {
      answerId: number;
      timer: ReturnType<typeof setTimeout>;
      retry: () => void;
    }
  | undefined;

/** Whether answer `id`'s Retry at… is still on screen. */
const shows = (id: number) =>
  document.querySelector(`[data-retry-answer="${id}"]`)?.isConnected === true;

/** Longest a window waits to retry by itself: a day, as runs do. */
const MAX_RETRY_WAIT_MS = 24 * 60 * 60_000;

/** The line under the last answer when its tool is out; none otherwise. */
export function answerOut(
  answer: ConversationMessage,
  options: SignInProblemOptions & AnswerActions,
  now: Date = new Date(),
): HTMLElement[] {
  if (!answer.error) return [];
  const connection = answerConnection(answer.ai, options.project);
  const out = outOf(connection, now);
  if (!out) return [];
  const tool = nameOf(connection);
  const words =
    out.until === null
      ? `${tool} is out of usage, reset time unknown.`
      : `${tool} is out until ${resetWhen(out.until, now)}.`;
  const line = el(
    'div',
    { className: 'chat-error chat-out-of-usage' },
    el('span', { textContent: words }),
  );
  const other = otherModel(connection, options, now);
  if (other)
    line.append(
      button(
        `Ask ${nameOf(other.connection)} instead`,
        () => options.retry(answer, other.ai),
        { className: 'small' },
      ),
    );
  if (out.until !== null) line.append(retryAt(answer, out.until, options, now));
  return [line];
}

/** The first model of another connection in the menu that has room. */
function otherModel(
  connection: ConnectionId,
  options: SignInProblemOptions & AnswerActions,
  now: Date,
) {
  for (const model of options.models()) {
    const its = answerConnection(model.ai, options.project);
    if (its === connection || outOf(its, now)) continue;
    return { ai: model.ai, connection: its };
  }
  return undefined;
}

/** Retry at 15:40: asks again by itself then, while the window is open. */
function retryAt(
  answer: ConversationMessage,
  until: string,
  options: AnswerActions,
  now: Date,
): HTMLButtonElement {
  const when = resetWhen(until, now);
  const armed = () => waiting?.answerId === answer.id;
  // A redraw of the armed answer: the timer asks through this drawing.
  if (waiting && armed()) waiting.retry = () => options.retry(answer);
  const control = button(
    armed() ? `Retrying ${when}` : `Retry ${when}`,
    () => {
      if (armed()) {
        clearTimeout(waiting?.timer);
        waiting = undefined;
        control.textContent = `Retry ${when}`;
        control.setAttribute('aria-pressed', 'false');
        return;
      }
      if (waiting) clearTimeout(waiting.timer);
      const delay = Math.min(
        Math.max(Date.parse(until) - Date.now(), 0) + 30_000,
        MAX_RETRY_WAIT_MS,
      );
      waiting = {
        answerId: answer.id,
        retry: () => options.retry(answer),
        timer: setTimeout(() => {
          const due = waiting;
          waiting = undefined;
          if (due && shows(due.answerId)) due.retry();
        }, delay),
      };
      control.textContent = `Retrying ${when}`;
      control.setAttribute('aria-pressed', 'true');
    },
    { className: 'small' },
  );
  control.setAttribute('aria-pressed', String(armed()));
  control.dataset['retryAnswer'] = String(answer.id);
  control.title =
    'Asks again by itself once the plan is back. Press again to cancel.';
  return control;
}
