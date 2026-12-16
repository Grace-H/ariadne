/**
 * Where agents are at work now (#1223), as the host tells it: one feed per
 * host connection, shared by the page tree, the sidebar's parts and the
 * rail's project tiles. The host pushes the whole list whenever it changes
 * (a few runs, a few pages each), so the feed never polls, and a host that
 * goes away takes the dots with it.
 */
import type { RunActivity } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { followHost } from '../follow-host.ts';
import { latestAnswer } from '../latest-answer.ts';

type FeedApi = Pick<
  AriadneBridge,
  'call' | 'onHostEvent' | 'onHostState' | 'getHostState'
>;

export interface RunActivityFeed {
  /** The runs at work now. The same array until the host reports a change. */
  list(): readonly RunActivity[];
  /** Calls `listener` after each change; returns how to stop. */
  onChange(listener: () => void): () => void;
}

const feeds = new WeakMap<object, RunActivityFeed>();

/** The feed of this connection, started on first use. */
export function runActivityOf(api: FeedApi): RunActivityFeed {
  const found = feeds.get(api);
  if (found) return found;
  const made = createFeed(api);
  feeds.set(api, made);
  return made;
}

function createFeed(api: FeedApi): RunActivityFeed {
  const loads = latestAnswer();
  const listeners = new Set<() => void>();
  let list: readonly RunActivity[] = [];

  function take(next: readonly RunActivity[]): void {
    if (JSON.stringify(next) === JSON.stringify(list)) return;
    list = next;
    for (const listener of listeners) listener();
  }

  followHost(api, {
    load: () => {
      const asked = loads.ask();
      api.call('runs.activity').then(
        (activity) => {
          if (!asked.stale()) take(activity);
        },
        // The dots wait for the next connection or change.
        () => undefined,
      );
    },
  });
  api.onHostEvent((event) => {
    if (event.event !== 'runs.activity') return;
    // A pushed list is newer than any answer still on its way.
    loads.drop();
    take(event.data.activity);
  });
  api.onHostState((state) => {
    // Runs the host no longer reports cannot be told to stop: show none.
    if (state.status !== 'connected') {
      loads.drop();
      take([]);
    }
  });

  return {
    list: () => list,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
