/**
 * Whether a restore owns the workspace: from the moment `backups.restore`
 * is called until it fails, or until the restart that swaps the backup in.
 * Only one restore at a time takes it, and schedules and scheduled mail
 * start nothing while it is held, so no run or mail goes out from data that
 * is about to be replaced (#1393).
 */
export class RestoreState {
  #held = false;

  /** A restore is being staged, or waits for the restart. */
  get active(): boolean {
    return this.#held;
  }

  /** Takes the workspace for a restore; false when another one has it. */
  begin(): boolean {
    if (this.#held) return false;
    this.#held = true;
    return true;
  }

  /** The restore failed: the workspace stays as it was. */
  end(): void {
    this.#held = false;
  }
}
