import { z } from 'zod';
import { ConnectionId } from './connection-ids.ts';
import { RunId } from './run-events.ts';
import { AgentRun, RunPrompt } from './runs.ts';

/*
 * What the user can do with a run its plan's limit stopped (#991): resume
 * it now, stop waiting (`runs.stop`), or continue it on another tool or
 * account with a hand-off brief.
 */

export const RunLimitMethods = {
  /**
   * Resumes a run waiting for its limit now, with the reply that waits
   * with it or "continue", whether or not the plan is back.
   */
  'runs.resumeNow': {
    params: z.object({ id: RunId }),
    result: AgentRun,
  },
  /**
   * Continues an ended run on another connection (#1053): a new session of
   * that tool in the same folder, told what happened so far in a brief the
   * host builds from the run's timeline and the folder's Git state. The
   * run keeps its identity for Git and GitHub and its permission mode;
   * `text` is added to the brief as the user's own words.
   */
  'runs.continueOn': {
    params: z.object({
      id: RunId,
      connection: ConnectionId,
      text: RunPrompt.optional(),
    }),
    result: AgentRun,
  },
} as const;
