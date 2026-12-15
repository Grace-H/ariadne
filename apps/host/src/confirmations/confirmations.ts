import { randomUUID } from 'node:crypto';
import {
  CONFIRM_WAIT_MS,
  MAX_CONFIRM_TEXT_CHARS,
  MAX_PENDING_CONFIRMATIONS,
  type Confirmation,
} from '@ariadne/contracts';

/** What a question was answered with. Only `allowed` goes ahead. */
export type ConfirmAnswer = 'allowed' | 'declined' | 'unanswered';

/** What a tool asks: written by the host from what it knows, never the model. */
interface ConfirmRequest {
  title: string;
  detail: string;
  /** The button that goes ahead. */
  action: string;
  /** Who is asking, in words. */
  asker: string;
}

/** Asks the user and waits for their own answer. */
/** `signal` ends the question when the tool call is cancelled or gone. */
export type Ask = (
  request: ConfirmRequest,
  signal?: AbortSignal,
) => Promise<ConfirmAnswer>;

interface Waiting {
  confirmation: Confirmation;
  settle: (answer: ConfirmAnswer) => void;
}

const cut = (text: string) => text.slice(0, MAX_CONFIRM_TEXT_CHARS);

/**
 * Questions to the user before something is removed for good. A tool asks and
 * waits; the question shows in the app, and only a client's answer lets it
 * go ahead. No answer in `waitMs`, a full queue or a closed host all count as
 * "unanswered", which never removes anything.
 */
export class Confirmations {
  readonly #waiting = new Map<string, Waiting>();
  readonly #listeners = new Set<() => void>();
  readonly #waitMs: number;
  #closed = false;

  constructor({ waitMs = CONFIRM_WAIT_MS }: { waitMs?: number } = {}) {
    this.#waitMs = waitMs;
  }

  /** Asks the user; settles with their answer. Never rejects. */
  readonly ask: Ask = (request, signal) => {
    if (signal?.aborted) return Promise.resolve('unanswered');
    if (this.#closed || this.#waiting.size >= MAX_PENDING_CONFIRMATIONS)
      return Promise.resolve('unanswered');
    const id = randomUUID();
    return new Promise<ConfirmAnswer>((resolve) => {
      const timer = setTimeout(
        () => this.#settle(id, 'unanswered'),
        this.#waitMs,
      );
      timer.unref();
      this.#waiting.set(id, {
        confirmation: {
          id,
          title: cut(request.title),
          detail: cut(request.detail),
          action: request.action.slice(0, 80),
          asker: request.asker.slice(0, 200),
          askedAt: new Date().toISOString(),
        },
        settle: (answer) => {
          clearTimeout(timer);
          resolve(answer);
        },
      });
      signal?.addEventListener('abort', () => this.#settle(id, 'unanswered'), {
        once: true,
      });
      this.#changed();
    });
  };

  /** The questions that wait, oldest first. */
  list(): Confirmation[] {
    return [...this.#waiting.values()].map(({ confirmation }) => confirmation);
  }

  /** The user's answer; false when the question no longer waited. */
  answer(id: string, allow: boolean): boolean {
    return this.#settle(id, allow ? 'allowed' : 'declined');
  }

  /** Runs `listener` when a question comes or goes. */
  onChange(listener: () => void): void {
    this.#listeners.add(listener);
  }

  /** Ends every question as unanswered. */
  close(): void {
    this.#closed = true;
    for (const id of [...this.#waiting.keys()]) this.#settle(id, 'unanswered');
  }

  #settle(id: string, answer: ConfirmAnswer): boolean {
    const waiting = this.#waiting.get(id);
    if (!waiting) return false;
    this.#waiting.delete(id);
    waiting.settle(answer);
    this.#changed();
    return true;
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}

/**
 * What a tool tells the model when the user did not say yes, so it knows
 * nothing was removed and does not try again behind the user's back.
 */
export function notRemoved(answer: Exclude<ConfirmAnswer, 'allowed'>): string {
  return answer === 'declined'
    ? 'The user said no in Ariadne. Nothing was removed. Do not ask again unless the user asks.'
    : 'The user did not answer in Ariadne in time, or the app is not open. Nothing was removed. Tell the user what you wanted to remove and ask them to try again.';
}

/** Who asks, in words, for the question the user sees. */
export function askerOf(actor: { kind: string } | undefined): string {
  return actor?.kind === 'assistant' ? 'The assistant' : 'An agent';
}
