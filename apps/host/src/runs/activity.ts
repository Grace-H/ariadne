import {
  MAX_ACTIVITY_PAGES,
  runState,
  type AgentRun,
  type RunActivity,
} from '@ariadne/contracts';
import { ActorOrigin } from '../origins.ts';
import type { PageChange, PageStore } from '../pages.ts';
import type { Clients } from '../host-feature.ts';
import type { AgentRuns } from './runs.ts';

/** Most runs kept at once: far more than can work side by side. */
const MAX_RUNS = 500;

/**
 * Where the runs at work are touching (#1223): each working run, with its
 * project and the pages it changed through Ariadne's tools. A run that edits
 * files outside Ariadne names no pages, so its dot sits on the project. A
 * run's pages are forgotten when it stops, so every map here is bounded by
 * the runs working now.
 */
export class RunActivities {
  readonly #working = new Map<string, Omit<RunActivity, 'pageIds'>>();
  readonly #pages = new Map<string, Set<string>>();
  readonly #listeners = new Set<(activity: RunActivity[]) => void>();
  /** What listeners last heard, so a change that moves nothing is not sent. */
  #told = '[]';

  /** Calls `listener` with every working run whenever that changes. */
  onChange(listener: (activity: RunActivity[]) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** The runs at work now. */
  list(): RunActivity[] {
    return [...this.#working].map(([runId, run]) => ({
      ...run,
      runId,
      pageIds: [...(this.#pages.get(runId) ?? [])],
    }));
  }

  /** A run changed: it counts while it works, and is forgotten once it stops. */
  noteRun(run: AgentRun): void {
    if (runState(run) === 'working') {
      if (!this.#working.has(run.id) && this.#working.size >= MAX_RUNS) return;
      this.#working.set(run.id, {
        runId: run.id,
        title: run.title,
        harness: run.harness,
        projectId: run.projectId,
      });
    } else {
      this.#working.delete(run.id);
      this.#pages.delete(run.id);
    }
    this.#tell();
  }

  noteRemoved(runId: string): void {
    this.#working.delete(runId);
    this.#pages.delete(runId);
    this.#tell();
  }

  /** A change to pages: an agent run's edit marks its page. */
  notePages(change: PageChange): void {
    if (change.kind !== 'update') return;
    const { origin } = change;
    if (!(origin instanceof ActorOrigin) || origin.actor.kind !== 'agent')
      return;
    const { runId } = origin.actor;
    if (!runId || !this.#working.has(runId)) return;
    const pages = this.#pages.get(runId) ?? new Set<string>();
    // The latest pages stay: touching one again moves it to the end.
    pages.delete(change.id);
    pages.add(change.id);
    if (pages.size > MAX_ACTIVITY_PAGES)
      pages.delete(pages.values().next().value as string);
    this.#pages.set(runId, pages);
    this.#tell();
  }

  /**
   * Follows the runs and the pages' changes, and tells every client of the
   * working runs whenever that changes. Returns how to stop.
   */
  follow({
    pages,
    runs,
    clients,
  }: {
    pages: Pick<PageStore, 'onChange'>;
    runs: Pick<AgentRuns, 'onChange'>;
    clients: Pick<Clients, 'broadcast'>;
  }): () => void {
    const stops = [
      this.onChange((activity) =>
        clients.broadcast({
          type: 'event',
          event: 'runs.activity',
          data: { activity },
        }),
      ),
      pages.onChange((change) => this.notePages(change)),
      runs.onChange((change) => {
        if (change.kind === 'removed') this.noteRemoved(change.runId);
        else if (change.kind === 'run') this.noteRun(change.run);
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }

  #tell(): void {
    const activity = this.list();
    const key = JSON.stringify(activity);
    if (key === this.#told) return;
    this.#told = key;
    for (const listener of this.#listeners) listener(activity);
  }
}
