import type { MailReplyHead } from '@ariadne/contracts';

/** A reply form as it would be saved: null text when nothing is worth keeping. */
export interface ReplyDraftState {
  draft: string | null;
  head: MailReplyHead;
}

/**
 * Keeps a reply form's draft in the host while the user types: a moment
 * after typing stops, or at once on demand. A save
 * counts only once the host answered it; one that failed is sent again by
 * the next save, even when nothing changed since (#1385).
 */
export interface ReplySaver {
  /**
   * Saves the form now if the host may not hold it as it stands, and
   * resolves to whether it does once every save on its way landed.
   */
  save(): Promise<boolean>;
  /** Saves a moment after typing stops, and at least every interval. */
  soon(): void;
  /** Drops a save waiting for the pause. */
  stop(): void;
  /** The host holds `state` already: there is nothing to save. */
  hostHolds(state: ReplyDraftState): void;
  /** The host's copy may differ from the form now: the next save sends. */
  stale(): void;
  /** A save waits for the pause, or has not been answered yet. */
  busy(): boolean;
}

// Save at most once per interval, even when typing never pauses.
const SAVE_AFTER_MS = 500;

const serialize = (state: ReplyDraftState) => JSON.stringify(state);

export function createReplySaver(options: {
  /** What the host holds when the form opens. */
  initial: ReplyDraftState;
  /** The form as it would be saved now. */
  current(): ReplyDraftState;
  send(state: ReplyDraftState): Promise<unknown>;
  /** A save starts, or one waits for the pause: the user's edit wins. */
  editing(): void;
  /** The host kept `state`. */
  saved(state: ReplyDraftState): void;
  failed(error: unknown): void;
}): ReplySaver {
  /** What the host holds, or is being sent; '' when that is unknown. */
  let held = serialize(options.initial);
  /** The last save's outcome: it holds the newest form. */
  let last: Promise<boolean> = Promise.resolve(true);
  let saving = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function stop(): void {
    clearTimeout(timer);
    timer = undefined;
  }

  function save(): Promise<boolean> {
    stop();
    const state = options.current();
    const said = serialize(state);
    if (said === held) return last;
    options.editing();
    held = said;
    // Saves go out at once: the host answers them in the order they left.
    last = options.send(state).then(
      () => {
        options.saved(state);
        return true;
      },
      (error: unknown) => {
        // Sent again by the next save, unless a newer one is on its way.
        if (held === said) held = '';
        options.failed(error);
        return false;
      },
    );
    saving += 1;
    const done = last;
    void done.finally(() => (saving -= 1));
    return done;
  }

  return {
    save,
    soon() {
      options.editing();
      timer ??= setTimeout(() => void save(), SAVE_AFTER_MS);
    },
    stop,
    hostHolds(state) {
      held = serialize(state);
      // What the host holds now supersedes how an earlier save went.
      last = last.then(() => true);
    },
    stale() {
      held = '';
    },
    busy: () => saving > 0 || timer !== undefined,
  };
}
