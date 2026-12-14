import type { HealthResponse } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HostAnswerError, type HostConnectionState } from './host-client.ts';
import {
  restoreAndReload,
  whenHostRestarted,
  type HostStates,
  type RestoreSteps,
} from './host-restart.ts';

const health = (startedAt: string): HealthResponse => ({
  status: 'ok',
  protocolVersion: 1,
  hostVersion: 'dev',
  startedAt,
});

function fakeClient(state: HostConnectionState) {
  const listeners = new Set<(state: HostConnectionState) => void>();
  let current = state;
  const client: HostStates & { set(next: HostConnectionState): void } = {
    get state() {
      return current;
    },
    onState(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(next) {
      current = next;
      for (const listener of listeners) listener(next);
    },
  };
  return { client, listeners };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('whenHostRestarted', () => {
  it('waits for a host that started later, not the same one reconnecting', async () => {
    const { client, listeners } = fakeClient({
      status: 'connected',
      health: health('2026-12-10T07:00:00.000Z'),
    });
    let restarted = false;
    void whenHostRestarted(client, 60_000).then(() => (restarted = true));

    client.set({ status: 'reconnecting', attempt: 1, retryInMs: 100 });
    client.set({
      status: 'connected',
      health: health('2026-12-10T07:00:00.000Z'),
    });
    await Promise.resolve();
    expect(restarted).toBe(false);

    client.set({
      status: 'connected',
      health: health('2026-12-10T07:05:00.000Z'),
    });
    await Promise.resolve();
    expect(restarted).toBe(true);
    expect(listeners.size).toBe(0);
  });

  it('resolves at once when already on a host other than `before`', async () => {
    const { client, listeners } = fakeClient({
      status: 'connected',
      health: health('2026-12-10T07:05:00.000Z'),
    });
    await whenHostRestarted(client, 60_000, '2026-12-10T07:00:00.000Z');
    expect(listeners.size).toBe(0);
  });

  it('gives up waiting after the timeout', async () => {
    const { client, listeners } = fakeClient({ status: 'connecting' });
    let restarted = false;
    void whenHostRestarted(client, 60_000).then(() => (restarted = true));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(restarted).toBe(true);
    expect(listeners.size).toBe(0);
  });
});

describe('restoreAndReload', () => {
  const NAME = 'ariadne-2026-12-09.sqlite';
  const SINCE = new Date('2026-12-10T07:00:00.000Z');

  function steps(saved = true) {
    const log: string[] = [];
    let restarted!: () => void;
    const s: RestoreSteps = {
      flushAll: () => {
        log.push('flush');
        return Promise.resolve(saved);
      },
      fence: (on) => log.push(on ? 'fence' : 'unfence'),
      startedAt: () => 'old host',
      restore: (name) => {
        log.push(`restore ${name}`);
        return Promise.resolve();
      },
      whenRestarted: (before) =>
        new Promise<void>((resolve) => {
          log.push(`wait for a host after the ${before ?? 'none'}`);
          restarted = resolve;
        }),
      restored: (name, since) => {
        log.push(`ask ${name} since ${since.toISOString()}`);
        return Promise.resolve(true);
      },
      done: (after) => log.push(after ? 'keep, after' : 'keep'),
      reloadAll: () => log.push('reload'),
    };
    return { log, restart: () => restarted(), steps: s };
  }

  it('saves, fences, restores, reloads at once and again on the new host', async () => {
    const { log, restart, steps: s } = steps();
    const done = restoreAndReload(NAME, s, () => SINCE);
    await vi.advanceTimersByTimeAsync(0);
    expect(log).toEqual([
      'flush',
      'fence',
      `restore ${NAME}`,
      'keep',
      'wait for a host after the old host',
      'reload',
    ]);
    restart();
    await done;
    expect(log.slice(6)).toEqual(['reload', 'unfence']);
  });

  it('restores nothing while a window cannot save', async () => {
    const { log, steps: s } = steps(false);
    await expect(restoreAndReload(NAME, s)).rejects.toThrow(
      'could not be saved',
    );
    expect(log).toEqual(['flush']);
  });

  it('reloads nothing and lets windows save again when the host refuses', async () => {
    const { log, steps: s } = steps();
    s.restore = () =>
      Promise.reject(new HostAnswerError('bad_request: Agents are working'));
    await expect(restoreAndReload(NAME, s)).rejects.toThrow(
      'Agents are working',
    );
    expect(log).not.toContain('reload');
    expect(log).not.toContain('keep');
    expect(log.at(-1)).toBe('unfence');
  });

  it('finds a restore whose answer was lost on the restarted host', async () => {
    const { log, restart, steps: s } = steps();
    s.restore = () => Promise.reject(new Error('backups.restore timed out'));
    const done = restoreAndReload(NAME, s, () => SINCE);
    await vi.advanceTimersByTimeAsync(0);
    expect(log.at(-1)).toBe('wait for a host after the old host');
    restart();
    await done;
    expect(log.slice(-4)).toEqual([
      `ask ${NAME} since ${SINCE.toISOString()}`,
      'keep, after',
      'reload',
      'unfence',
    ]);
  });

  it('says so when a restore whose answer was lost did not happen', async () => {
    const { log, restart, steps: s } = steps();
    s.restore = () =>
      Promise.reject(new Error('Connection to the host closed'));
    s.restored = () => Promise.resolve(false);
    const done = restoreAndReload(NAME, s);
    const failed = expect(done).rejects.toThrow(
      'The restore may not have finished (Connection to the host closed)',
    );
    await vi.advanceTimersByTimeAsync(0);
    restart();
    await failed;
    expect(log).not.toContain('reload');
    expect(log).not.toContain('keep, after');
    expect(log.at(-1)).toBe('unfence');
  });
});
