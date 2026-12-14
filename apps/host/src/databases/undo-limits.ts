import { fitsInMessage, MAX_SNAPSHOT_ROWS } from '@ariadne/contracts';
import { PageError } from '../page-rows.ts';

/*
 * What a change may take along so its Undo still works: the client sends
 * the old values back in one message, so the host measures that message
 * before it changes anything.
 */

/**
 * Refuses a change whose Undo couldn't carry every value back: too many
 * rows, or an Undo request (`method` with `params`, as the client sends it)
 * too big for one host message. Called before anything is written.
 */
export function requireUndoable(
  values: readonly unknown[],
  name: string,
  request: { method: string; params: unknown },
): void {
  if (values.length > MAX_SNAPSHOT_ROWS) {
    throw new PageError(
      `${name} has values in more than ${MAX_SNAPSHOT_ROWS.toLocaleString('en-US')} rows, too many to undo. Change fewer rows at a time.`,
    );
  }
  if (!fitsInMessage(request.method, request.params)) {
    throw new PageError(
      `${name} holds too much to undo in one step. Change fewer rows at a time.`,
    );
  }
}
