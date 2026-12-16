import {
  MAX_LIMIT_WAIT_MS,
  type AgentRun,
  type ConnectionOut,
} from '@ariadne/contracts';
import { eq, sql } from 'drizzle-orm';
import type { WorkspaceDb } from '../../db/index.ts';
import { agentRuns } from '../../db/schema.ts';
import {
  runConnection,
  type RunRecords,
  type RunRow,
} from '../records/records.ts';
import { cap, MAX_ERROR_CHARS, thrownText } from '../records/text.ts';
import { RunError } from '../run-error.ts';
import {
  MAX_WAITING_REPLY_CHARS,
  readWait,
  type LimitWait,
} from './limit-wait.ts';
import { waitedWords } from './waited-words.ts';

/*
 * Runs waiting for their plan's limit resume by themselves (#1052). A run
 * whose turn its limit stopped gets a time to try again: the reset its tool
 * gave, or, when that is unknown or turned out early, a growing gap (10,
 * 20, 40 minutes…). At that time the host sends the reply the user wrote
 * meanwhile, or "continue". Runs on one account resume a minute apart, so
 * they don't all hit the limit again together. The wait is stored with the
 * run, so a restart, sleep or update only makes it late. After a day it
 * gives up and says so. Stop, and anything else that ends the wait, wins
 * over the timer: each try reads the run again first.
 */

/** What a resumed run is told when no reply of the user's waits. */
export const CONTINUE_TEXT =
  'Your usage limit has reset. Continue where you left off.';
/** The first gap when the reset time is unknown or was early. */
const FIRST_GAP_MS = 10 * 60_000;
/** The longest gap between tries. */
const MAX_GAP_MS = 3 * 60 * 60_000;
/** Runs on one account resume at least this far apart. */
const RESUME_SPACING_MS = 60_000;
/** A tool's reset time, plus this, so a clock a little ahead isn't early. */
const RESET_MARGIN_MS = 30_000;
/** How soon a waiting run's next try holds new runs from the queue. */
const HOLD_AHEAD_MS = 5 * 60_000;
/** Longest timer: a computer that slept wakes it at most this late. */
const MAX_TIMER_MS = 60_000;

export interface LimitWaitsOptions {
  db: WorkspaceDb;
  records: RunRecords;
  /** Which connections are out now; undefined without a usage store. */
  out: () =>
    | { of(connection: string): Pick<ConnectionOut, 'until'> | undefined }
    | undefined;
  now: () => Date;
  /** The run's tool, for the timeline: "Claude Code". */
  toolName: (row: RunRow) => string;
  /** Resumes a run with `text`; its timeline shows `note` instead. */
  send: (id: string, text: string, note: string) => Promise<AgentRun>;
  /** Starts queued runs whose connection is back. */
  pump: () => void;
  /** Whether queued runs wait for a connection that is out. */
  held: () => boolean;
  closed: () => boolean;
  timers?: Timers | undefined;
}

export interface Timers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const NODE_TIMERS: Timers = {
  set: (run, ms) => setTimeout(run, ms).unref(),
  clear: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export class LimitWaits {
  readonly #options: LimitWaitsOptions;
  readonly #timers: Timers;
  #timer: unknown;
  #ticking: Promise<void> | undefined;
  /** When a run of each connection was last resumed, by `Date.now()` time. */
  readonly #lastResumed = new Map<string, number>();
  /** Runs resumed after a wait, with that wait, until their turn ends. */
  readonly #resumed = new Map<string, LimitWait>();

  constructor(options: LimitWaitsOptions) {
    this.#options = options;
    this.#timers = options.timers ?? NODE_TIMERS;
  }

  /** Gives waiting runs a time to try again where they lack one; starts the timer. */
  start(): void {
    for (const row of this.#waiting())
      if (readWait(row.limitWait)?.retryAt == null) this.#plan(row);
    this.schedule();
  }

  /** A run's agent exited: one its limit stopped starts, or goes on, waiting. */
  ended(id: string): void {
    const from = this.#resumed.get(id);
    this.#resumed.delete(id);
    const { records } = this.#options;
    if (records.exists(id)) {
      const row = records.require(id);
      if (row.status === 'limited') this.#plan(row, from);
    }
    this.schedule();
  }

  /**
   * A reply to a run waiting for its limit waits with it while the plan is
   * out. Undefined when the run isn't waiting, or its plan is back with no
   * reply waiting: the reply then goes the usual way.
   */
  async reply(id: string, text: string): Promise<AgentRun | undefined> {
    const { records, send } = this.#options;
    const row = records.require(id);
    if (row.status !== 'limited') return undefined;
    const wait = readWait(row.limitWait);
    if (!wait) return undefined;
    const reply = wait.reply === null ? text : `${wait.reply}\n\n${text}`;
    if (reply.length > MAX_WAITING_REPLY_CHARS)
      throw new RunError('The replies waiting with this run are too long.');
    if (!this.#stillOut(row)) {
      if (wait.reply === null) return undefined;
      // The plan is back: the reply goes now, with the one that waited.
      records.append(id, [{ kind: 'user', text }]);
      return send(id, reply, 'Sent with the reply that waited.');
    }
    records.append(id, [{ kind: 'user', text }]);
    this.#store(id, { ...wait, reply });
    return records.announce(id);
  }

  /**
   * Holds a run about to start while its plan is out: it waits, and starts
   * with `prompt` at the reset. False when the plan has room.
   */
  hold(id: string, prompt: string): boolean {
    const { records, toolName } = this.#options;
    const row = records.require(id);
    const out = this.#options.out()?.of(runConnection(row));
    if (!out) return false;
    records.note(
      id,
      `${toolName(row)} is out of usage, so this run starts when its plan resets.`,
    );
    records.update(id, {
      status: 'limited',
      limitResumesAt: out.until,
      limitWait: JSON.stringify({ ...this.#fresh(), reply: prompt }),
    });
    this.#plan(records.require(id));
    this.schedule();
    return true;
  }

  /** **Resume now**: sends the waiting reply or "continue" at once. */
  async resumeNow(id: string): Promise<AgentRun> {
    const row = this.#options.records.require(id);
    if (row.status !== 'limited')
      throw new RunError('This run is not waiting for a limit.');
    const wait = readWait(row.limitWait) ?? this.#fresh();
    return this.#resume(row, wait, 'now');
  }

  /** **Stop waiting**: the run stops; a reply can still go on with it. */
  stop(id: string): AgentRun | undefined {
    const { records, now } = this.#options;
    if (records.require(id).status !== 'limited') return undefined;
    records.note(id, 'Stopped waiting for the limit.');
    records.update(id, { status: 'stopped', endedAt: now().toISOString() });
    this.schedule();
    return records.announce(id);
  }

  /** Resumes the runs whose time came, one per account a minute apart. */
  tick(): Promise<void> {
    this.#ticking ??= this.#due().finally(() => {
      this.#ticking = undefined;
      this.schedule();
    });
    return this.#ticking;
  }

  /** Sets the timer for the next try, or the next look at held queued runs. */
  schedule(): void {
    const { closed, now, held } = this.#options;
    if (this.#timer !== undefined) this.#timers.clear(this.#timer);
    this.#timer = undefined;
    if (closed()) return;
    const at = now().getTime();
    let next = held() ? at + MAX_TIMER_MS : Number.POSITIVE_INFINITY;
    for (const row of this.#waiting()) {
      const retryAt = readWait(row.limitWait)?.retryAt;
      if (retryAt == null) continue;
      const spaced =
        (this.#lastResumed.get(runConnection(row)) ?? -Infinity) +
        RESUME_SPACING_MS;
      next = Math.min(next, Math.max(Date.parse(retryAt), spaced));
    }
    if (next === Number.POSITIVE_INFINITY) return;
    const delay = Math.min(Math.max(next - at, 1_000), MAX_TIMER_MS);
    this.#timer = this.#timers.set(() => void this.tick(), delay);
  }

  close(): void {
    if (this.#timer !== undefined) this.#timers.clear(this.#timer);
    this.#timer = undefined;
  }

  async #due(): Promise<void> {
    const { closed, now, pump } = this.#options;
    if (closed()) return;
    pump();
    for (const row of this.#waiting()) {
      if (closed()) return;
      const wait = readWait(row.limitWait);
      if (!wait?.retryAt) {
        this.#plan(row);
        continue;
      }
      const at = now().getTime();
      if (Date.parse(wait.retryAt) > at) continue;
      // Another run on the account may have found it out until later.
      const until = this.#outUntil(row);
      if (until !== undefined && until > at) {
        this.#plan(row);
        continue;
      }
      const connection = runConnection(row);
      const last = this.#lastResumed.get(connection);
      if (last !== undefined && at - last < RESUME_SPACING_MS) continue;
      // Read again: the user may have stopped or resumed it meanwhile.
      const fresh = this.#options.records.require(row.id);
      if (fresh.status !== 'limited') continue;
      this.#lastResumed.set(connection, at);
      await this.#resume(
        fresh,
        readWait(fresh.limitWait) ?? wait,
        'timer',
      ).catch((error: unknown) =>
        console.warn('[runs] could not resume', error),
      );
    }
  }

  async #resume(
    row: RunRow,
    wait: LimitWait,
    how: 'now' | 'timer',
  ): Promise<AgentRun> {
    const { records, now, toolName, send } = this.#options;
    const waited = waitedWords(now().getTime() - Date.parse(wait.since));
    const tool = toolName(row);
    const note =
      how === 'now'
        ? `Resumed by hand after waiting ${waited} for ${tool}’s limit.`
        : `Waited ${waited} for ${tool}’s limit.`;
    this.#resumed.set(row.id, wait);
    try {
      return await send(row.id, wait.reply ?? CONTINUE_TEXT, note);
    } catch (error) {
      this.#resumed.delete(row.id);
      if (how === 'now') throw error;
      // The run can't go on (its folder is gone, its project archived).
      records.update(row.id, {
        status: 'failed',
        error: cap(
          `Could not resume after the limit: ${thrownText(error)}`,
          MAX_ERROR_CHARS,
        ),
        endedAt: now().toISOString(),
      });
      return records.announce(row.id);
    }
  }

  /**
   * Gives a waiting run its time to try again: its tool's reset when that
   * is still ahead, else a gap that doubles with each try. `from` is the
   * wait it was resumed from, when the plan turned out still out.
   */
  #plan(row: RunRow, from?: LimitWait): void {
    const { records, now, toolName } = this.#options;
    const stored = readWait(row.limitWait);
    const at = now().getTime();
    const since = from?.since ?? stored?.since ?? new Date(at).toISOString();
    const tries = from ? from.tries + 1 : (stored?.tries ?? 0);
    const reply = stored?.reply ?? null;
    const giveUpAt = Date.parse(since) + MAX_LIMIT_WAIT_MS;
    if (at >= giveUpAt) return this.#giveUp(row);
    const reset = Math.max(
      row.limitResumesAt === null ? 0 : Date.parse(row.limitResumesAt),
      this.#outUntil(row) ?? 0,
    );
    const retry =
      reset > at
        ? reset + RESET_MARGIN_MS
        : at + Math.min(FIRST_GAP_MS * 2 ** tries, MAX_GAP_MS);
    const retryAt = new Date(Math.min(retry, giveUpAt)).toISOString();
    this.#store(row.id, { retryAt, since, tries, reply });
    if (from)
      records.note(
        row.id,
        `${toolName(row)} was still out of usage. Trying again in ${waitedWords(Date.parse(retryAt) - at)}.`,
      );
    records.announce(row.id);
  }

  #giveUp(row: RunRow): void {
    const { records, now, toolName } = this.#options;
    records.update(row.id, {
      status: 'failed',
      error: `${toolName(row)} was still out of usage after a day of waiting. Reply to try again, or continue on another tool.`,
      endedAt: now().toISOString(),
    });
    records.announce(row.id);
  }

  /**
   * Whether the run's plan is out still, by its tool's reset or its
   * connection. A try planned by a gap alone doesn't hold a reply back:
   * the user may know the plan is back.
   */
  #stillOut(row: RunRow): boolean {
    const at = this.#options.now().getTime();
    const reset =
      row.limitResumesAt === null ? 0 : Date.parse(row.limitResumesAt);
    return Math.max(reset, this.#outUntil(row) ?? 0) > at;
  }

  /** Until when the run's connection is out, by `Date.parse` time. */
  #outUntil(row: RunRow): number | undefined {
    const out = this.#options.out()?.of(runConnection(row));
    return out?.until ? Date.parse(out.until) : undefined;
  }

  #store(id: string, wait: LimitWait): void {
    this.#options.records.update(id, { limitWait: JSON.stringify(wait) });
  }

  #fresh(): LimitWait {
    const since = this.#options.now().toISOString();
    return { retryAt: null, since, tries: 0, reply: null };
  }

  /**
   * Whether a run waits for `connection`'s limit and is about to go on: new
   * runs from the queue let it go first when the plan is back. A run whose
   * next try is far off (a long gap) holds nothing.
   */
  waitsOn(connection: string): boolean {
    const soon = this.#options.now().getTime() + HOLD_AHEAD_MS;
    return this.#waiting().some((row) => {
      if (runConnection(row) !== connection) return false;
      const retryAt = readWait(row.limitWait)?.retryAt;
      return !retryAt || Date.parse(retryAt) <= soon;
    });
  }

  /** The runs waiting for their limit, soonest first. */
  #waiting(): RunRow[] {
    return this.#options.db
      .select()
      .from(agentRuns)
      .where(eq(agentRuns.status, 'limited'))
      .orderBy(
        sql`json_extract(${agentRuns.limitWait}, '$.retryAt')`,
        sql`rowid`,
      )
      .all();
  }
}
