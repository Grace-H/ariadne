import { RunLimitWait } from '@ariadne/contracts';
import { z } from 'zod';

/*
 * A `limited` run's wait as the host stores it (`agent_runs.limit_wait`,
 * #1052): `RunLimitWait` with the reply itself in place of whether one
 * waits. Kept only while the run is `limited` (`RunRecords.update`).
 */

/** Longest reply kept waiting with a run, in characters. */
export const MAX_WAITING_REPLY_CHARS = 100_000;

export const LimitWait = RunLimitWait.omit({ replyWaits: true }).extend({
  /** What the user wrote meanwhile, sent when it resumes; null for none. */
  reply: z.string().max(MAX_WAITING_REPLY_CHARS).nullable(),
});
export type LimitWait = z.infer<typeof LimitWait>;

/** The stored wait, or undefined when there is none or it can't be read. */
export function readWait(stored: string | null): LimitWait | undefined {
  if (stored === null) return undefined;
  try {
    const parsed = LimitWait.safeParse(JSON.parse(stored));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** How the wait shows to clients: whether a reply waits, not its words. */
export function shownWait(stored: string | null): RunLimitWait | null {
  const wait = readWait(stored);
  if (!wait) return null;
  const { reply, ...rest } = wait;
  return { ...rest, replyWaits: reply !== null };
}
