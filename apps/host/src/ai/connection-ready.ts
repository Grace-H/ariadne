import {
  githubCopilot,
  type AddedConnection,
  type ConnectionId,
} from '@ariadne/contracts';
import { copilotSignInProblem } from '../acp/copilot-settings.ts';
import type { ConnectionFinder } from './sign-in-folder.ts';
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
  added: ConnectionFinder & { list(): readonly AddedConnection[] },
  now: () => number = Date.now,
): (connection: ConnectionId) => Promise<boolean> {
  const answers = new Map<string, { ready: boolean; at: number }>();
  const check = async (connection: ConnectionId) => {
    // An identity's GitHub account has no row in Settings › AI. Check
    // the same login as a run before an automatic hand-off.
    const github = githubCopilot(connection);
    if (github) {
      const env = added.githubEnv?.(github.identityId, github.login);
      const home = env?.['COPILOT_HOME'];
      if (!home || !(await access.acp.copilot.find())) return false;
      return (await copilotSignInProblem({ home, env })) === undefined;
    }
    const [status] = await connectionStatuses(access, added.list(), connection);
    return (
      status !== undefined && status.found !== null && status.signedIn !== false
    );
  };
  return async (connection) => {
    const known = answers.get(connection);
    if (known !== undefined && now() - known.at < ANSWER_MS) return known.ready;
    const ready = await check(connection);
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
