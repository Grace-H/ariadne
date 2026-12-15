import type { HostClient } from '../host-client.ts';
import type { BrowserProfiles } from './profiles.ts';

/**
 * Tells the host which profiles exist, on every connect once the app is
 * ready, so it forgets the history of any deleted while it could not be
 * reached (the clear that follows a deletion is not retried). Skipped when
 * the saved profile list could not be read: the list is then incomplete
 * and would wrongly erase other profiles' history. Never throws: history
 * is kept a little longer and the next connect tries again.
 */
export function syncHistoryProfiles(
  client: Pick<HostClient, 'call' | 'onState' | 'state'>,
  profiles: () => { state(): BrowserProfiles; listLost: boolean },
  ready: Promise<unknown> = Promise.resolve(),
): void {
  const send = () => {
    void ready.then(() => {
      const service = profiles();
      const ids = service.state().profiles.map((profile) => profile.id);
      if (service.listLost || ids.length === 0) return;
      return client
        .call('browserHistory.keepProfiles', { profiles: ids })
        .catch((error: unknown) => {
          console.warn('[browser] could not sync history profiles', error);
        });
    });
  };
  client.onState((state) => {
    if (state.status === 'connected') send();
  });
  if (client.state.status === 'connected') send();
}
