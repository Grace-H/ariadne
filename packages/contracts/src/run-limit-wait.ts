import { z } from 'zod';

/*
 * A run waiting for its plan's limit (#1052): the host resumes it by itself
 * at `retryAt`, as if the user had replied "continue", or with the reply
 * the user wrote meanwhile.
 */

/**
 * How a `limited` run's wait stands:
 * - `retryAt`: when the host resumes it; null while it is not set yet.
 * - `since`: when the wait began. After a day of waiting it gives up.
 * - `tries`: how often it was resumed and found the plan still out; each
 *   try waits longer (10, 20, 40 minutes…).
 * - `replyWaits`: a reply the user wrote waits to be sent with it.
 */
export const RunLimitWait = z.object({
  retryAt: z.iso.datetime().nullable(),
  since: z.iso.datetime(),
  tries: z.number().int().nonnegative(),
  replyWaits: z.boolean(),
});
export type RunLimitWait = z.infer<typeof RunLimitWait>;

/** How long a run waits for its plan before it gives up. */
export const MAX_LIMIT_WAIT_MS = 24 * 60 * 60_000;

/** A wait longer than this tells the user with a notification. */
export const LONG_LIMIT_WAIT_MS = 2 * 60 * 60_000;
