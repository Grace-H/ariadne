import { describe, expect, it, vi } from 'vitest';
import { syncHistoryProfiles } from './history-profiles.ts';

type State = { status: string };

function fakeClient(initial: State, call = vi.fn().mockResolvedValue({})) {
  const listeners: ((state: State) => void)[] = [];
  const client = {
    state: initial,
    call,
    onState: (listener: (state: State) => void) => {
      listeners.push(listener);
      return () => undefined;
    },
  };
  return {
    client,
    call,
    emit: (state: State) => listeners.forEach((l) => l(state)),
  };
}

describe('syncHistoryProfiles', () => {
  it('sends the live profiles on every connect', async () => {
    const { client, call, emit } = fakeClient({ status: 'connecting' });
    syncHistoryProfiles(client as never, () => ({
      listLost: false,
      state: () => ({ profiles: [{ id: 'personal' }, { id: 'p-1' }] }) as never,
    }));
    expect(call).not.toHaveBeenCalled();
    emit({ status: 'connected' });
    emit({ status: 'disconnected' });
    emit({ status: 'connected' });
    await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(2));
    expect(call).toHaveBeenCalledWith('browserHistory.keepProfiles', {
      profiles: ['personal', 'p-1'],
    });
  });

  it('sends when already connected, and survives a failed call', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const failing = vi.fn().mockRejectedValue(new Error('offline'));
    const { client } = fakeClient({ status: 'connected' }, failing);
    syncHistoryProfiles(client as never, () => ({
      listLost: false,
      state: () => ({ profiles: [{ id: 'personal' }] }) as never,
    }));
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(failing).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('sends nothing when the saved profile list was lost', async () => {
    const { client, call } = fakeClient({ status: 'connected' });
    syncHistoryProfiles(client as never, () => ({
      listLost: true,
      state: () => ({ profiles: [{ id: 'personal' }] }) as never,
    }));
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(call).not.toHaveBeenCalled();
  });
});
