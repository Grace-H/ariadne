// How long the window spent on one key (#1479), from the times the page
// noted for it. Plain numbers in and out, so the order of a frame and a
// timer can be tested without a window. Run by `scripts/benchmark/`.

/**
 * `at` is the key event's time, `timerAt` when a task queued behind its
 * handlers ran (left out if none ran before the frame), `frameAt` when the
 * next frame was drawn and `endAt` when a task queued after that frame ran.
 *
 * `raw` is the whole span from the key to the end of its frame. `adjusted`
 * leaves out the time the window sat idle waiting for the screen's next
 * frame (up to 16.7 ms at 60 Hz), or a key that costs nothing would already
 * miss a 16 ms budget by chance. That idle time is known only when the
 * timer ran before the frame: the window then had finished its handlers at
 * `timerAt` and waited until `frameAt`. When the frame ran first, nothing
 * shows the window was idle, so all of the span counts.
 */
export interface KeyMarks {
  at: number;
  timerAt?: number;
  frameAt: number;
  endAt: number;
}

/** One key's whole span and the span less its idle wait for a frame. */
export interface KeyTime {
  raw: number;
  adjusted: number;
}

export function keyTime({ at, timerAt, frameAt, endAt }: KeyMarks): KeyTime {
  const raw = Math.max(0, endAt - at);
  const idle =
    timerAt !== undefined && timerAt <= frameAt
      ? Math.max(0, frameAt - timerAt)
      : 0;
  return { raw, adjusted: Math.max(0, raw - idle) };
}

/** The adjusted and the raw times of every key. */
export function keySamples(keys: readonly KeyMarks[]): {
  times: number[];
  raw: number[];
} {
  const times = keys.map(keyTime);
  return {
    times: times.map((each) => each.adjusted),
    raw: times.map((each) => each.raw),
  };
}
