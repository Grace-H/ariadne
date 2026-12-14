/**
 * Whether a backup restore is under way, from the moment main asks the host
 * for it until the windows run on the restored workspace (#1393). Meanwhile
 * the windows' calls to the host are refused, so nothing typed lands in the
 * data the restore replaces, and the Backups section can still follow it.
 */
export class RestoreFence {
  #on = false;

  get on(): boolean {
    return this.#on;
  }

  set(on: boolean): void {
    this.#on = on;
  }

  /** Whether a window may call `method` now. */
  allows(method: unknown): boolean {
    return !this.#on || method === 'backups.status';
  }
}

/** What a window's call hears while a restore is under way. */
export const RESTORING_TEXT =
  'Ariadne is restoring a backup and restarts on it in a moment. Changes made now would be lost.';
