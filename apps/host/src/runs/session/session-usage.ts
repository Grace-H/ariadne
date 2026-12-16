import type { LimitReport } from '../../usage/limit-reports.ts';
import type { UsageBatch } from '../../usage/reports.ts';
import type { UsageStore } from '../../usage/store.ts';
import type { RunRecords, RunRow } from '../records/records.ts';

/*
 * What a run's agent reports of its spending: its tokens and its plan's
 * limit windows, passed on to the usage store. A failure here never stops
 * the run, so each is logged and let go.
 */

/** Records the tokens one turn of run `row` spent. */
export function recordRunUsage(
  usage: UsageStore | undefined,
  records: RunRecords,
  row: RunRow,
  batch: UsageBatch,
): void {
  try {
    usage?.record({
      ...batch,
      owner: {
        tool: row.harness,
        connection: row.connection ?? row.harness,
        identityId: row.identityId,
        projectId: row.projectId,
        runId: row.id,
      },
      // The agent names its session before its first turn ends.
      sessionId: records.exists(row.id)
        ? records.require(row.id).sessionId
        : row.sessionId,
    });
  } catch (error) {
    console.error("[runs] could not record a run's usage", error);
  }
}

/** A window an agent reported reached, as a run's turn saw it. */
export interface ReachedLimit {
  window: string;
  /** The latest reset among the windows reached this turn; null if none said. */
  resetsAt: string | null;
}

/**
 * Records the limit windows run `row`'s agent reported; what the turn has
 * reached so far (`before` and these reports together), if anything.
 */
export function recordRunLimits(
  usage: UsageStore | undefined,
  row: RunRow,
  reports: LimitReport[],
  before?: ReachedLimit,
): ReachedLimit | undefined {
  if (row.harness !== 'claude' && row.harness !== 'codex') return before;
  const owner = { tool: row.harness, account: row.connection ?? row.harness };
  try {
    usage?.limits.report(owner, reports);
  } catch (error) {
    console.error("[runs] could not record a run's limits", error);
  }
  const reached = reports.filter((report) => report.status === 'reached');
  const first = reached[0];
  if (!first) return before;
  const times = [before?.resetsAt, ...reached.map((r) => r.resetsAt)];
  return {
    window: before?.window ?? first.window,
    resetsAt: times.reduce<string | null>(
      (latest, time) =>
        time && (latest === null || time > latest) ? time : latest,
      null,
    ),
  };
}

/** Counts run `row` as stopped by the limit `window`. */
export function countLimitStop(
  usage: UsageStore | undefined,
  row: RunRow,
  window: string,
): void {
  if (row.harness !== 'claude' && row.harness !== 'codex') return;
  const owner = { tool: row.harness, account: row.connection ?? row.harness };
  try {
    usage?.limits.stopped(owner, window, row.id);
  } catch (error) {
    console.error('[runs] could not count a run stopped by a limit', error);
  }
}
