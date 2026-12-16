import type { ConnectionOut, HostEvent } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import {
  followConnectionOut,
  onConnectionOut,
  outOf,
  outText,
} from './connection-out.ts';

function follow(answers: ConnectionOut[][]) {
  const listeners = new Set<(event: HostEvent) => void>();
  const states = new Set<(state: { status: string }) => void>();
  const api = {
    call: (method: string) => {
      expect(method).toBe('usage.out');
      return Promise.resolve(answers.shift() ?? []);
    },
    getHostState: () => Promise.resolve({ status: 'connected' }),
    onHostEvent: (listener: (event: HostEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onHostState: (listener: (state: { status: string }) => void) => {
      states.add(listener);
      return () => states.delete(listener);
    },
  };
  followConnectionOut(api as never, (error) => {
    throw error;
  });
  return {
    changed: () => {
      for (const listener of listeners)
        listener({
          type: 'event',
          event: 'usage.limitsChanged',
          data: { at: '2026-12-16T12:00:00.000Z' },
        });
    },
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('connections out of usage', () => {
  it('follows the host, and a time that passed means the connection is back', async () => {
    let heard = 0;
    onConnectionOut(() => (heard += 1));
    const host = follow([
      [{ connection: 'claude', until: '2026-12-16T15:40:00.000Z' }],
      [],
    ]);
    await settle();
    const now = new Date('2026-12-16T12:00:00.000Z');
    expect(outOf('claude', now)).toEqual({ until: '2026-12-16T15:40:00.000Z' });
    expect(outOf('codex', now)).toBeUndefined();
    expect(
      outOf('claude', new Date('2026-12-16T15:41:00.000Z')),
    ).toBeUndefined();
    host.changed();
    await settle();
    expect(outOf('claude', now)).toBeUndefined();
    expect(heard).toBe(2);
  });

  it('words it', () => {
    expect(outText(null)).toBe('Out of usage, reset time unknown');
    expect(
      outText('2026-12-16T15:40:00', new Date('2026-12-16T12:00:00')),
    ).toMatch(/^Out until today /);
  });
});
