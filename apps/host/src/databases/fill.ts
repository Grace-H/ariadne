import {
  canFill,
  type FillProgress,
  type FillRequest,
  type FillSetup,
} from '@ariadne/contracts';
import { eq, isNotNull } from 'drizzle-orm';
import type { Ask } from '../confirmations/confirmations.ts';
import { properties } from '../db/databases-schema.ts';
import { AI_ORIGIN, USER_ORIGIN } from '../origins.ts';
import { PageError, requireLive, sliced } from '../page-rows.ts';
import { RpcError } from '../rpc.ts';
import {
  eligible,
  fillRow,
  undoFill,
  type Candidate,
  type FillContext,
  type Target,
} from './fill-row.ts';

type Options = FillContext & { ask: Ask };
type Job = {
  progress: FillProgress;
  cancel: AbortController;
  done: Promise<void>;
};
const idle = (setup: FillSetup | null): FillProgress => ({
  setup,
  running: false,
  total: 0,
  processed: 0,
  changed: 0,
  message: '',
});

function target({ db, workspace }: Options, id: string) {
  const row = db.select().from(properties).where(eq(properties.id, id)).get();
  if (!row || !canFill(row.type))
    throw new PageError(
      'Choose an editable text, number, date or choice property.',
    );
  if (row.databaseId) {
    requireLive(db, row.databaseId);
    if (!workspace.pages.databases.is(row.databaseId))
      throw new PageError('Turn this page into a database first.');
  }
  const p: Target = {
    id,
    databaseId: row.databaseId ?? row.projectId!,
    onTasks: row.projectId !== null,
    name: row.name,
    options: row.options,
    type: row.type,
  };
  return { p, setup: row.fill };
}

/** One sequential background job per property. The host owns the question,
 * even when a tool requested the fill. Only the app can enable refresh. */
export class PropertyFills {
  #options: Options;
  #jobs = new Map<string, Job>();
  #watch = new Set<string>();
  #active = new Set<Job>();
  #pending = new Map<string, Set<string>>();
  #timer?: NodeJS.Timeout;
  constructor(options: Options) {
    this.#options = options;
    for (const { id, fill } of options.db
      .select()
      .from(properties)
      .where(isNotNull(properties.fill))
      .all()) {
      if (fill?.refresh) this.#watch.add(id);
    }
  }

  /**
   * `keepManual` is for an agent or the assistant starting a fill: rows
   * holding a value somebody typed are skipped, so only the user's own
   * Fill replaces what they wrote.
   */
  request(
    id: string,
    request: FillRequest,
    asker = 'AI fill',
    keepManual = false,
  ): FillProgress {
    const { p, setup } = target(this.#options, id);
    const job = this.#jobs.get(id);
    switch (request.action) {
      case 'status':
        return job ? { ...job.progress, setup } : idle(setup);
      case 'start':
        return this.#begin(p, request.setup ?? setup, asker, keepManual);
      case 'undo':
        undoFill(this.#options, p, request.rowId, request.expected);
        this.#pending.get(id)?.delete(request.rowId);
        return { ...idle(setup), message: 'Undid this fill.' };
      case 'stop':
      case 'clear': {
        job?.cancel.abort();
        this.#jobs.delete(id);
        this.#pending.delete(id);
        const keep = request.action === 'stop' ? stopped(setup) : null;
        this.#save(id, keep);
        return {
          ...idle(keep),
          message: keep
            ? 'Stopped. Completed values are kept.'
            : 'AI fill off. Values are kept.',
        };
      }
    }
  }

  #begin(
    p: Target,
    wanted: FillSetup | null,
    asker: string,
    keepManual: boolean,
  ) {
    if (!wanted)
      throw new PageError('Open the property menu and set up AI fill first.');
    const rows = eligible(this.#options.db, p);
    return this.#start(
      p,
      wanted,
      keepManual ? rows.filter(canReplace) : rows,
      asker,
    );
  }

  #save(id: string, fill: FillSetup | null) {
    this.#options.db
      .update(properties)
      .set({ fill })
      .where(eq(properties.id, id))
      .run();
    if (fill?.refresh) this.#watch.add(id);
    else this.#watch.delete(id);
  }

  #start(p: Target, setup: FillSetup, ids: Candidate[], asker: string) {
    if (this.#jobs.get(p.id)?.progress.running)
      throw new PageError('AI fill is running. Stop it before starting again.');
    const progress = { ...idle(setup), total: ids.length, running: true };
    const cancel = new AbortController();
    const job: Job = { progress, cancel, done: Promise.resolve() };
    this.#jobs.set(p.id, job);
    this.#active.add(job);
    job.done = this.#run({ p, setup, ids, asker }, job)
      .catch((error: unknown) => {
        if (!cancel.signal.aborted) progress.message = problem(error);
      })
      .finally(() => {
        this.#active.delete(job);
        progress.running = false;
        // Only the latest results are needed when reopening a menu.
        if (this.#jobs.size > 100) {
          for (const [key, old] of this.#jobs) {
            if (!old.progress.running && old !== job) this.#jobs.delete(key);
            if (this.#jobs.size <= 100) break;
          }
        }
        if (this.#pending.has(p.id)) this.#schedule();
      });
    return { ...progress };
  }

  async #run(
    {
      p,
      setup,
      ids,
      asker,
    }: { p: Target; setup: FillSetup; ids: Candidate[]; asker: string },
    { progress, cancel: { signal } }: Job,
  ) {
    if (ids.length > 25) {
      progress.message = 'Waiting for your confirmation.';
      const answer = await this.#options.ask(
        {
          title: `Fill ${p.name} for ${ids.length} rows?`,
          detail: `The assistant will read each row and replace existing values. Prompt: ${setup.prompt}`,
          action: 'Fill rows',
          asker,
        },
        signal,
      );
      if (answer !== 'allowed') {
        progress.message = 'No rows filled. Start again to retry.';
        return;
      }
    }
    signal.throwIfAborted();
    const current = this.#check(p);
    if (JSON.stringify(current) !== JSON.stringify(setup))
      this.#save(p.id, setup);
    progress.message = '';
    for (const id of ids) {
      signal.throwIfAborted();
      this.#check(p);
      try {
        if (await fillRow(this.#options, p, id, { setup, signal }))
          progress.changed++;
      } catch (error) {
        if (!(error instanceof PageError)) throw error;
        progress.message = problem(error);
      }
      progress.processed++;
    }
  }

  #check(p: Target) {
    const current = target(this.#options, p.id);
    if (JSON.stringify(current.p) !== JSON.stringify(p))
      throw new PageError(
        'The property changed. Check its settings and run AI fill again.',
      );
    return current.setup;
  }

  /** Merge bursts of typing and bulk changes. Assistant writes and Undo
   * must never start another fill, including across two watched columns. */
  changed(ids: readonly string[], origin: unknown) {
    if (
      !this.#watch.size ||
      !ids.length ||
      origin === AI_ORIGIN ||
      origin === USER_ORIGIN
    )
      return;
    for (const id of this.#watch) {
      const pending = this.#pending.get(id) ?? new Set<string>();
      for (const row of ids) pending.add(row);
      this.#pending.set(id, pending);
    }
    this.#schedule();
  }

  #schedule() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#refresh(), 750);
  }

  #refresh() {
    for (const [id, pending] of this.#pending) {
      if (this.#jobs.get(id)?.progress.running) continue;
      this.#pending.delete(id);
      try {
        const { p, setup } = target(this.#options, id);
        if (!setup?.refresh) {
          this.#watch.delete(id);
          continue;
        }
        const ids = sliced([...pending])
          .flatMap((slice) => eligible(this.#options.db, p, slice))
          .filter(canReplace);
        if (ids.length) this.#start(p, setup, ids, 'Automatic refresh');
      } catch (error) {
        if (!(error instanceof PageError))
          console.error('[host] AI fill refresh failed', error);
      }
    }
  }

  async close() {
    clearTimeout(this.#timer);
    this.#pending.clear();
    this.#watch.clear();
    const jobs = [...this.#active];
    for (const job of jobs) job.cancel.abort();
    await Promise.all(jobs.map((job) => job.done));
  }
}

/** A row with no value yet, or one an earlier fill wrote. */
const canReplace = (row: Candidate & { mark: unknown }) =>
  row.previous === null || row.mark !== null;

function problem(error: unknown) {
  if (error instanceof RpcError)
    return error.message + ' Check the prompt and try again.';
  console.error('[host] AI fill failed', error);
  return 'Check your AI connection in Settings and try again.';
}

function stopped(setup: FillSetup | null) {
  return setup ? { ...setup, refresh: false } : null;
}
