import type { MailStatus } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { createCountBadge } from '../count-badge.ts';
import { followHost } from '../follow-host.ts';
import { latestAnswer } from '../latest-answer.ts';

export type UnreadBadgeApi = Pick<
  AriadneBridge,
  'call' | 'onHostEvent' | 'onHostState' | 'getHostState'
>;

/** What the Mail button's screen reader text says for `count` unread messages. */
function unreadText(count: number): string {
  return count === 1 ? '1 unread message' : `${count} unread messages`;
}

/**
 * A count on the Mail button of unread messages in the inbox, as the host
 * keeps it: it drops once a message is opened in any window.
 */
export function createUnreadBadge(
  row: HTMLElement,
  api: UnreadBadgeApi,
  variant: 'row' | 'corner' = 'corner',
): void {
  const badge = createCountBadge(row, variant);

  function render({ account, unread = 0 }: MailStatus): void {
    const value = account ? unread : 0;
    // Unread mail is open work, not a demand: a quiet number.
    badge.set({ kind: 'open', value, words: unreadText(value) });
  }

  /** Pushed changes win over the answer to an older load. */
  const statuses = latestAnswer();
  followHost(api, {
    load: () => {
      const asked = statuses.ask();
      api.call('mail.status').then(
        (status) => {
          if (!asked.stale()) render(status);
        },
        // The badge waits for the next connection or change.
        () => undefined,
      );
    },
  });
  api.onHostEvent((event) => {
    if (event.event !== 'mail.changed') return;
    statuses.drop();
    render(event.data.status);
  });
}
