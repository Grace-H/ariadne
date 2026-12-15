import type { UsageTokens, UsageTool } from '@ariadne/contracts';
import { eq, lt } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { usageSessionCounts } from '../db/usage-schema.ts';
import type { UsageReport } from './reports.ts';

/**
 * A tool's session and one of its models, whose counts go on, or the
 * whole session (`allModels`) for a tool that counts across its models.
 */
export interface SessionModel {
  tool: UsageTool;
  sessionId: string;
  model: string | null;
  allModels: boolean;
}

/**
 * A session's last count as its tool reported it, and what unfinished
 * turns since then spent, which the tool's next count may include.
 */
export interface SessionCount {
  count: UsageReport;
  unfinished: UsageTokens;
}

export const keyOf = ({ tool, sessionId, model, allModels }: SessionModel) =>
  JSON.stringify(allModels ? [tool, sessionId] : [tool, sessionId, model]);

/**
 * Keeps a session's last count (`usage_session_counts`), in the
 * transaction of the entries it goes with.
 */
export function storeCount(
  db: WorkspaceDb,
  key: SessionModel,
  { count, unfinished }: SessionCount,
  at: string,
): void {
  const values = {
    model: key.allModels ? null : key.model,
    at,
    ...count.tokens,
    reported: count.reported,
    costUsd: count.costUsd,
    unfinishedInput: unfinished.input,
    unfinishedCacheRead: unfinished.cacheRead,
    unfinishedCacheWrite: unfinished.cacheWrite,
    unfinishedOutput: unfinished.output,
    unfinishedReasoning: unfinished.reasoning,
  };
  db.insert(usageSessionCounts)
    .values({ key: keyOf(key), ...values })
    .onConflictDoUpdate({ target: usageSessionCounts.key, set: values })
    .run();
}

/** A session's last count as kept, for one no longer in memory. */
export function storedCount(
  db: WorkspaceDb,
  key: SessionModel,
): SessionCount | undefined {
  const row = db
    .select()
    .from(usageSessionCounts)
    .where(eq(usageSessionCounts.key, keyOf(key)))
    .get();
  if (!row) return undefined;
  const tokens: UsageTokens = {
    input: row.input,
    cacheRead: row.cacheRead,
    cacheWrite: row.cacheWrite,
    output: row.output,
    reasoning: row.reasoning,
  };
  return {
    count: {
      model: row.model,
      tokens,
      costUsd: row.costUsd,
      reported: row.reported,
    },
    unfinished: {
      input: row.unfinishedInput,
      cacheRead: row.unfinishedCacheRead,
      cacheWrite: row.unfinishedCacheWrite,
      output: row.unfinishedOutput,
      reasoning: row.unfinishedReasoning,
    },
  };
}

/** Half a year: a session quiet that long is not likely to go on. */
const KEPT_MS = 183 * 24 * 3600 * 1000;

/** Drops the counts of sessions that reported nothing for half a year. */
export function pruneCounts(db: WorkspaceDb, now: Date): void {
  db.delete(usageSessionCounts)
    .where(
      lt(
        usageSessionCounts.at,
        new Date(now.getTime() - KEPT_MS).toISOString(),
      ),
    )
    .run();
}
