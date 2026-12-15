import { createHash } from 'node:crypto';

/** Most finished sends kept, so a late retry still finds its answer. */
const KEPT = 200;

interface Operation {
  /** A hash of the mail as asked, to tell a retry from an edited mail. */
  same: string;
  answer: Promise<unknown>;
  /** The send went through: its answer stands for any retry. */
  done: boolean;
}

/**
 * Makes a send happen once per operation id. The desktop gives up on a
 * call after a while, but the host's send keeps going, and the form lets
 * the user press Send again. A retry with the same id and the same mail
 * joins the send still going out or gets the first answer; it never
 * hands the mail to the SMTP server twice. A send that failed is
 * forgotten, since nothing went out, and an edited mail is a new send.
 * The answers are kept in memory, bounded; a restarted host starts clean.
 */
export class SendOnce {
  readonly #operations = new Map<string, Operation>();

  async run<T>(
    id: string | undefined,
    asked: unknown,
    send: () => Promise<T>,
  ): Promise<T> {
    if (id === undefined) return send();
    const same = createHash('sha256')
      .update(JSON.stringify(asked))
      .digest('hex');
    const known = this.#operations.get(id);
    if (known?.same === same) return known.answer as Promise<T>;
    const operation: Operation = {
      same,
      answer: Promise.resolve().then(send),
      done: false,
    };
    this.#operations.delete(id);
    this.#operations.set(id, operation);
    this.#trim();
    try {
      const answer = await operation.answer;
      operation.done = true;
      return answer as T;
    } catch (error) {
      if (this.#operations.get(id) === operation) this.#operations.delete(id);
      throw error;
    }
  }

  #trim(): void {
    for (const [id, operation] of this.#operations) {
      if (this.#operations.size <= KEPT) return;
      // Never drop a send that is still going out.
      if (operation.done) this.#operations.delete(id);
    }
  }
}
