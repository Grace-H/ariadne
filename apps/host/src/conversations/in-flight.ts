import type { ToolHook } from '../mcp-hook.ts';

/** Longest a stopped reply waits for a tool that is still writing. */
const SETTLE_MS = 8_000;

/**
 * The tool calls of one reply that have not answered yet. Stopping a reply
 * cuts its wait on a tool, not the tool: a mail move already on its way
 * still commits. The reply waits for such calls before it is saved, so
 * what they changed is listed with its Undo, and starts no call once it is
 * stopped, so nothing is written after it is saved.
 */
export class InFlight {
  readonly #running = new Set<Promise<unknown>>();
  readonly #signal: AbortSignal;

  constructor(signal: AbortSignal) {
    this.#signal = signal;
  }

  /** `hook`, run only while the reply is not stopped, and counted until it answers. */
  around(hook: ToolHook): ToolHook {
    return (name, args, run) => {
      if (this.#signal.aborted) throw new Error('The reply was stopped.');
      const result = hook(name, args, run);
      if (result instanceof Promise) {
        const running: Promise<unknown> = result.catch(() => {});
        this.#running.add(running);
        void running.then(() => this.#running.delete(running));
      }
      return result;
    };
  }

  /** Resolves once every call has answered, or after `SETTLE_MS`. */
  async settled(): Promise<void> {
    const until = Date.now() + SETTLE_MS;
    // Calls started while waiting are waited for too.
    while (this.#running.size > 0 && Date.now() < until) {
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, until - Date.now());
      });
      await Promise.race([Promise.all([...this.#running]), late]);
      clearTimeout(timer);
    }
  }
}
