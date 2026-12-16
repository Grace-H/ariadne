import { ConnectionId, type ConnectionOut } from '@ariadne/contracts';
import { eq } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { usageLimits } from '../db/usage-schema.ts';

/*
 * Which connections are out of usage right now, and until when (#1051).
 * Claude Code's and Codex's come from the windows they reported reached
 * (`usage_limits`, kept across restarts); the ACP tools report no windows,
 * so their state is marked by the error that stopped a turn and held in
 * memory. One answer for the run states, Settings and agents.
 */

/** How long a reached window with no reset time counts as out. */
const OUT_WITHOUT_RESET_MS = 60 * 60_000;
/** Most connections held in memory. */
const MAX_MARKS = 50;

interface Mark {
  /** When the plan is back; null when unknown. */
  until: string | null;
  at: string;
}

export class ConnectionsOut {
  readonly #db: WorkspaceDb;
  readonly #now: () => Date;
  readonly #changed: () => void;
  readonly #marks = new Map<string, Mark>();

  constructor(db: WorkspaceDb, now: () => Date, changed: () => void) {
    this.#db = db;
    this.#now = now;
    this.#changed = changed;
  }

  /** Marks a connection out, as a tool's error said; `until` null if unknown. */
  mark(connection: string, until: string | null): void {
    if (!ConnectionId.safeParse(connection).success) return;
    this.#marks.delete(connection);
    this.#marks.set(connection, { until, at: this.#now().toISOString() });
    // Oldest first: the map keeps insertion order.
    while (this.#marks.size > MAX_MARKS) {
      const oldest = this.#marks.keys().next().value;
      if (oldest === undefined) break;
      this.#marks.delete(oldest);
    }
    this.#changed();
  }

  /** The connection worked again: it is no longer out. */
  clear(connection: string): void {
    if (this.#marks.delete(connection)) this.#changed();
  }

  /**
   * Every connection that is out now, with the later of its resets. Times
   * are `toISOString` text everywhere, so they compare as text. A mark
   * that expired is dropped without an event: windows check times too.
   */
  list(): ConnectionOut[] {
    const now = this.#now();
    const out = new Map<string, string | null>();
    const keep = (connection: string, until: string | null) => {
      const known = out.get(connection);
      // The later reset wins; a time beats none.
      if (
        known === undefined ||
        (until !== null && (known === null || until > known))
      )
        out.set(connection, until);
    };
    const rows = this.#db
      .select({
        account: usageLimits.account,
        resetsAt: usageLimits.resetsAt,
        asOf: usageLimits.asOf,
      })
      .from(usageLimits)
      .where(eq(usageLimits.status, 'reached'))
      .all();
    for (const row of rows) {
      const until =
        row.resetsAt ??
        new Date(Date.parse(row.asOf) + OUT_WITHOUT_RESET_MS).toISOString();
      if (until <= now.toISOString()) continue;
      keep(row.account, row.resetsAt);
    }
    for (const [connection, mark] of this.#marks) {
      const until =
        mark.until ??
        new Date(Date.parse(mark.at) + OUT_WITHOUT_RESET_MS).toISOString();
      if (until <= now.toISOString()) {
        this.#marks.delete(connection);
        continue;
      }
      keep(connection, mark.until);
    }
    return [...out].flatMap(([connection, until]) => {
      const id = ConnectionId.safeParse(connection);
      return id.success ? [{ connection: id.data, until }] : [];
    });
  }

  /** Whether `connection` is out now, and until when (null: unknown). */
  of(connection: string): { until: string | null } | undefined {
    return this.list().find((out) => out.connection === connection);
  }
}
