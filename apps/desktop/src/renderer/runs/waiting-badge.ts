import type { AriadneBridge } from '../../ipc.ts';
import { createCountBadge } from '../count-badge.ts';
import {
  countWords,
  followNeedsYouCount,
  waitingBreakdown,
} from '../needs-you/count.ts';

type WaitingBadgeApi = Pick<
  AriadneBridge,
  'call' | 'onHostEvent' | 'onHostState' | 'getHostState' | 'sendRunSeen'
>;

export interface WaitingBadgeOptions {
  /** The Agent runs row in the sidebar. */
  row: HTMLElement;
  api: WaitingBadgeApi;
  /** The run Agent runs shows now, if it shows one. */
  shownRun: () => string | undefined;
  /** A project's name, for the count's breakdown. */
  projectName: (id: string) => string | undefined;
}

export interface WaitingBadge {
  /** The user opened run `id`: what it asks is read. */
  seen(id: string): void;
}

/**
 * The Needs you count on the Agent runs row: questions to answer, work to
 * review and recent failures, the same number in every window, from the
 * host's rule (`needsYouCount`). Opening a run marks what it asks read,
 * which closes its notification; the count stays until it is answered.
 */
export function createWaitingBadge({
  row,
  api,
  shownRun,
  projectName,
}: WaitingBadgeOptions): WaitingBadge {
  const badge = createCountBadge(row, 'corner');
  /** The run last marked read, so each opening asks the host once. */
  let read: string | undefined;

  function see(id: string): void {
    if (read === id) return;
    read = id;
    api.sendRunSeen({ runId: id });
    api.call('needsYou.markRead', { runId: id }).catch(() => {
      // Read again on the next opening or change.
      read = undefined;
    });
  }

  /** A run shown in a window in the background is not read yet. */
  function seeShown(): void {
    const shown = shownRun();
    if (shown && document.hasFocus()) see(shown);
  }

  followNeedsYouCount(api, ({ count, byProject }, pushed) => {
    badge.set({
      kind: 'waiting',
      value: count,
      words: countWords(count),
      breakdown: waitingBreakdown(byProject, projectName),
    });
    if (!pushed) return;
    // Something new may wait in the run on screen.
    read = undefined;
    seeShown();
  });
  window.addEventListener('focus', seeShown);

  return {
    seen: see,
  };
}
