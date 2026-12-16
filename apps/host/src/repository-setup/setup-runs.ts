import type { SetupResult } from '@ariadne/contracts';
import { RpcError } from '../rpc.ts';
import { runSetupCommand } from './run-command.ts';

/**
 * The setup commands run by hand or by a clone (not those of a run's copy,
 * which the queue owns): one at a time for each repository, each stoppable,
 * all stopped as the host closes.
 */
export class SetupRuns {
  readonly #running = new Map<string, AbortController>();
  readonly #ending = new Set<Promise<unknown>>();
  readonly #begin: () => () => void;

  /** `begin` counts the command as work an update waits for. */
  constructor(begin: () => () => void) {
    this.#begin = begin;
  }

  /** Runs `command` in `cwd` for the repository `key`; refuses a second at once. */
  async run(
    key: string,
    command: string,
    cwd: string,
    signal?: AbortSignal,
  ): Promise<SetupResult> {
    if (this.#running.has(key))
      throw new RpcError(
        'bad_request',
        'This repository is being set up already',
      );
    const own = new AbortController();
    this.#running.set(key, own);
    const stop = () => own.abort();
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
    const end = this.#begin();
    const working = runSetupCommand(command, cwd, { signal: own.signal });
    this.#ending.add(working);
    try {
      const { command: ran, ok, output } = await working;
      return { command: ran, ok, output };
    } finally {
      this.#ending.delete(working);
      signal?.removeEventListener('abort', stop);
      this.#running.delete(key);
      end();
    }
  }

  /** Whether the repository `key` is being set up. */
  isRunning(key: string): boolean {
    return this.#running.has(key);
  }

  /** Stops every command and waits for it to end, as the host closes. */
  async close(): Promise<void> {
    for (const each of this.#running.values()) each.abort();
    await Promise.all([...this.#ending]);
  }
}
