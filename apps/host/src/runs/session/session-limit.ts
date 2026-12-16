import { limitError } from '../../limits/limit-errors.ts';
import type { UsageStore } from '../../usage/store.ts';
import type { RunRow } from '../records/records.ts';
import type { ReachedLimit } from './session-usage.ts';

/*
 * Whether a run's turn ended because its plan is out of usage (#1051): the
 * run then waits for the plan instead of failing. Claude Code and Codex
 * report their windows, and a reached one says it; every tool's error text
 * says it too, in words `limitError` reads (the ACP tools say nothing
 * else). "Overloaded" and network errors are not limits.
 */

/** A run stopped by its plan's limit. */
export interface RunLimited {
  /** When the plan is back, as far as the tool said; null if unknown. */
  resumesAt: string | null;
}

/**
 * The limit that stopped a turn that ended in error, if one did. `reached`
 * is the window the tool reported reached during the turn; `texts` are
 * what it said when it ended. Marks the run's connection out.
 */
export function limitedTurn(
  usage: UsageStore | undefined,
  row: RunRow,
  turn: {
    reached: ReachedLimit | undefined;
    texts: readonly (string | undefined)[];
    now: Date;
  },
): RunLimited | undefined {
  const { reached, texts, now } = turn;
  const connection = row.connection ?? row.harness;
  const out = usage?.limits.out;
  if (reached !== undefined) {
    // The later of what this turn reached and what is out already.
    const times = [reached.resetsAt, out?.of(connection)?.until ?? null];
    const latest = times.reduce<string | null>(
      (best, time) => (time && (best === null || time > best) ? time : best),
      null,
    );
    return { resumesAt: latest };
  }
  // Claude Code and Codex report their windows: their agent's own words
  // (a run debugging a rate limiter) never make a limit. The ACP tools
  // report none, so their error text is all there is.
  if (row.harness === 'claude' || row.harness === 'codex') return undefined;
  for (const text of texts) {
    const found = text === undefined ? null : limitError(text, now);
    if (!found) continue;
    out?.mark(connection, found.resetsAt);
    return { resumesAt: found.resetsAt };
  }
  return undefined;
}

/** A turn ended well: a connection marked out by an error is out no more. */
export function turnWorked(usage: UsageStore | undefined, row: RunRow): void {
  usage?.limits.out.clear(row.connection ?? row.harness);
}
