import type { ConnectionId, ConnectionOut } from '@ariadne/contracts';
import { followHost, type FollowHostApi } from './follow-host.ts';
import type { AriadneBridge } from '../ipc.ts';
import { latestAnswer } from './latest-answer.ts';
import { resetWhen } from './usage/reset-time.ts';

/**
 * The connections whose plan is out of usage now and until when
 * (`usage.out`, #1051), as this window last heard it. One copy per window,
 * like connection names: Settings' Connections and the runs read it here
 * and redraw when it changes.
 */
let out: readonly ConnectionOut[] = [];
const listeners = new Set<() => void>();
/** A later answer or event outranks a load on its way. */
const loads = latestAnswer();

/** Whether `id` is out now, and until when (null: the tool gave no time). */
export function outOf(
  id: ConnectionId,
  now: Date = new Date(),
): { until: string | null } | undefined {
  const found = out.find((entry) => entry.connection === id);
  // A time that passed means it is back, whatever the host last said.
  if (
    !found ||
    (found.until !== null && Date.parse(found.until) <= now.getTime())
  )
    return undefined;
  return { until: found.until };
}

/** "Out until today 15:40", or "Out, reset time unknown". */
export function outText(until: string | null, now: Date = new Date()): string {
  return until === null
    ? 'Out of usage, reset time unknown'
    : `Out until ${resetWhen(until, now)}`;
}

/** Calls `listener` after the list changes; returns how to stop. */
export function onConnectionOut(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Loads the list on every connect and each time limits change. Called once
 * per window.
 */
export function followConnectionOut(
  api: FollowHostApi & Pick<AriadneBridge, 'call'>,
  onError: (error: unknown) => void,
): void {
  followHost(api, {
    load: () => {
      const asked = loads.ask();
      api.call('usage.out').then((answer) => {
        if (asked.stale()) return;
        if (JSON.stringify(answer) === JSON.stringify(out)) return;
        out = answer;
        for (const listener of listeners) listener();
      }, onError);
    },
    events: ['usage.limitsChanged'],
    onError,
  });
}
