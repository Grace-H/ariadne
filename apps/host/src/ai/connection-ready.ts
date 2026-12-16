import type { AddedConnection, ConnectionId } from '@ariadne/contracts';
import {
  connectionStatuses,
  type ConnectionAccess,
} from './connection-status.ts';

/** How long an answer holds: a run that is out looks again every minute. */
const ANSWER_MS = 60_000;
/** Most answers kept; a workspace has a handful of connections. */
const MAX_ANSWERS = 50;

/**
 * Whether a connection can start a run: its tool is installed and not known
 * to be signed out. It reads what the tool keeps on disk and starts no model,
 * so it costs no usage (#1054). A sign-in that can't be told counts as
 * ready, and a connection that was removed does not.
 */
export function connectionReady(
  access: ConnectionAccess,
  added: { list(): readonly AddedConnection[] },
  now: () => number = Date.now,
): (connection: ConnectionId) => Promise<boolean> {
  const answers = new Map<string, { ready: boolean; at: number }>();
  return async (connection) => {
    const known = answers.get(connection);
    if (known !== undefined && now() - known.at < ANSWER_MS) return known.ready;
    const [status] = await connectionStatuses(access, added.list(), connection);
    const ready =
      status !== undefined &&
      status.found !== null &&
      status.signedIn !== false;
    answers.delete(connection);
    answers.set(connection, { ready, at: now() });
    while (answers.size > MAX_ANSWERS) {
      const oldest = answers.keys().next().value;
      if (oldest === undefined) break;
      answers.delete(oldest);
    }
    return ready;
  };
}
