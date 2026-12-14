import { UpdateTooLargeError } from '@ariadne/editor';

/** The most rounds of saving before giving up on an editor that never settles. */
const MAX_ROUNDS = 5;

/**
 * Saves until nothing is left to save. One round sends what was pending when
 * it started; a title or text typed while it was on its way is not sent by
 * it, so a round that worked is followed by another while `clean()` is false.
 * Resolves true only when a round worked and nothing is pending afterwards,
 * so a window never closes over an edit typed during the last save.
 */
export async function saveUntilClean(
  round: () => Promise<boolean>,
  clean: () => boolean,
): Promise<boolean> {
  for (let i = 0; i < MAX_ROUNDS; i++) {
    if (!(await round())) return false;
    if (clean()) return true;
  }
  return false;
}

/** Whether a failed save was the edit's size, which retrying cannot fix. */
export function isTooLarge(results: readonly PromiseSettledResult<unknown>[]) {
  return results.some(
    (r) => r.status === 'rejected' && r.reason instanceof UpdateTooLargeError,
  );
}
