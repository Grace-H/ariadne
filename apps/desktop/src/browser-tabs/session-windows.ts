const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Most windows whose tabs are kept for the next start: a file of
 * `MAX_TABS`-tab windows stays well inside what is read back.
 */
export const MAX_SAVED_WINDOWS = 8;
/** How long a quit counts before it is taken as cancelled. */
export const QUIT_GRACE_MS = 60_000;

/**
 * Every window's tabs in one file, keyed by the window's slot ("1", "2", …).
 * A window claims the lowest slot no open window holds, so the first window
 * of the next start gets the first window's tabs and a second one gets the
 * second's. A window saving or closing changes only its own entry.
 */
export class WindowSessions {
  readonly #read: () => unknown;
  readonly #write: (text: string) => void;
  #entries: Map<string, unknown> | undefined;
  readonly #open = new Set<string>();
  #quitting = false;
  #quitTimer: NodeJS.Timeout | undefined;

  constructor(read: () => unknown, write: (text: string) => void) {
    this.#read = read;
    this.#write = write;
  }

  /**
   * The app is quitting: windows that close now are kept for the next start.
   * A quit can be cancelled, so this lapses after `QUIT_GRACE_MS`.
   */
  quitting(): void {
    this.#quitting = true;
    clearTimeout(this.#quitTimer);
    this.#quitTimer = setTimeout(() => {
      this.#quitting = false;
    }, QUIT_GRACE_MS);
    this.#quitTimer.unref();
  }

  /**
   * Claims a slot for a new window and gives what it kept last time: the
   * lowest saved slot no window holds (windows closed or lost in a crash
   * leave gaps), else the lowest free number.
   */
  claim(): { slot: string; saved: unknown } {
    const saved = [...this.#all().keys()]
      .filter((slot) => !this.#open.has(slot))
      .sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
    let number = 1;
    while (this.#open.has(String(number))) number += 1;
    const slot = saved[0] ?? String(number);
    this.#open.add(slot);
    return { slot, saved: this.#all().get(slot) };
  }

  /** Keeps `session` as the window's entry; throws when the file can't be written. */
  save(slot: string, session: unknown): void {
    const entries = this.#all();
    if (!entries.has(slot) && entries.size >= MAX_SAVED_WINDOWS) return;
    entries.set(slot, session);
    this.#flush(entries);
  }

  /**
   * The window is closed. Its tabs stay for the next start when it was the
   * last window or the app is quitting; a window closed beside others is gone.
   */
  release(slot: string): void {
    this.#open.delete(slot);
    if (this.#quitting || this.#open.size === 0) return;
    const entries = this.#all();
    if (!entries.delete(slot)) return;
    this.#flush(entries);
  }

  #flush(entries: Map<string, unknown>): void {
    this.#write(JSON.stringify({ windows: Object.fromEntries(entries) }));
  }

  /** The file's entries, read once. An older file of one window's tabs is slot "1". */
  #all(): Map<string, unknown> {
    if (this.#entries) return this.#entries;
    const file = this.#read();
    const entries = new Map<string, unknown>();
    if (isRecord(file) && isRecord(file.windows)) {
      for (const [slot, session] of Object.entries(file.windows)) {
        if (entries.size < MAX_SAVED_WINDOWS) entries.set(slot, session);
      }
    } else if (isRecord(file) && Array.isArray(file.tabs)) {
      entries.set('1', file);
    }
    this.#entries = entries;
    return entries;
  }
}
