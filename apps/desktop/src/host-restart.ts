import { HostAnswerError, type HostConnectionState } from './host-client.ts';

/** The part of `HostClient` that tells when the host changes. */
export interface HostStates {
  readonly state: HostConnectionState;
  onState(listener: (state: HostConnectionState) => void): () => void;
}

/** When the host the client is connected to now started, if it is connected. */
export function hostStartedAt(client: HostStates): string | undefined {
  return client.state.status === 'connected'
    ? client.state.health.startedAt
    : undefined;
}

/**
 * Resolves once the client is connected to a host other than the one that
 * started at `before` (by default the one it is connected to now), or after
 * `timeoutMs` at most. Call before the client has seen the new host, such as
 * right after asking the host to restart.
 */
export function whenHostRestarted(
  client: HostStates,
  timeoutMs: number,
  before: string | undefined = hostStartedAt(client),
): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      stop();
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    const stop = client.onState((state) => {
      if (state.status === 'connected' && state.health.startedAt !== before) {
        done();
      }
    });
    // Already on another host: the answer was lost and the host restarted.
    const current = hostStartedAt(client);
    if (current !== undefined && current !== before) done();
  });
}

/** What a restore needs from main: the windows and the host connection. */
export interface RestoreSteps {
  /** Asks every window to save pending edits; false when some could not. */
  flushAll(): Promise<boolean>;
  /**
   * Refuses (true) or lets through again (false) the windows' calls to the
   * host, so nothing typed during the restore lands in data it replaces.
   */
  fence(on: boolean): void;
  /** When the host connected now started (`hostStartedAt`). */
  startedAt(): string | undefined;
  /** Asks the host to stage the backup and restart on it. */
  restore(name: string): Promise<unknown>;
  /**
   * Resolves once the client is connected to a host that started later than
   * the one that started at `before`.
   */
  whenRestarted(before: string | undefined): Promise<void>;
  /**
   * Asks the host now connected whether it runs on backup `name`, restored
   * after `since`; for a restore whose answer was lost.
   */
  restored(name: string, since: Date): Promise<boolean>;
  /**
   * The restore went through: keeps what must outlive it (the passphrase
   * typed for it). `restarted` says whether the host has restarted already.
   */
  done(restarted: boolean): void;
  reloadAll(): void;
}

/**
 * Restores the backup `name` under every window. Edits still on their way
 * would end up with the data being set aside, so it refuses while a window
 * cannot save, and fences the windows' calls until the windows reload on
 * the restored workspace. Windows reload at once, so none keeps an old page
 * to send back after the restart, and again once the host runs on the
 * backup, so every window shows it, whatever it loaded in between.
 *
 * When the answer is lost (a timeout, the connection closing as the host
 * restarts), the host may well have restored: it waits for the host to come
 * back and asks it, and goes on as after an answer if it did (#1393).
 */
export async function restoreAndReload(
  name: string,
  steps: RestoreSteps,
  now: () => Date = () => new Date(),
): Promise<void> {
  if (!(await steps.flushAll())) {
    throw new Error(
      'Some edits could not be saved yet. Try the restore again in a moment.',
    );
  }
  steps.fence(true);
  try {
    const before = steps.startedAt();
    const since = now();
    try {
      await steps.restore(name);
    } catch (error) {
      if (error instanceof HostAnswerError) throw error;
      await steps.whenRestarted(before);
      if (!(await steps.restored(name, since).catch(() => false))) {
        throw new Error(
          `The restore may not have finished (${errorText(error)}). Settings › Backups shows the last restore that did.`,
          { cause: error },
        );
      }
      steps.done(true);
      steps.reloadAll();
      return;
    }
    steps.done(false);
    // Set up before the reload, while the client still knows the old host.
    const restarted = steps.whenRestarted(before);
    steps.reloadAll();
    await restarted;
    steps.reloadAll();
  } finally {
    steps.fence(false);
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
