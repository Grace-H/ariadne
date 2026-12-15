import { describe, expect, it, vi } from 'vitest';
import {
  MAX_SAVED_WINDOWS,
  QUIT_GRACE_MS,
  WindowSessions,
} from './session-windows.ts';

/** A file in memory, which can fail its next write. */
function fileInMemory(initial?: unknown) {
  const file = {
    text: initial === undefined ? undefined : JSON.stringify(initial),
    failNext: false,
    writes: 0,
  };
  const sessions = new WindowSessions(
    () => (file.text === undefined ? undefined : JSON.parse(file.text)),
    (text) => {
      if (file.failNext) {
        file.failNext = false;
        throw new Error('disk full');
      }
      file.writes += 1;
      file.text = text;
    },
  );
  const saved = () =>
    (JSON.parse(file.text ?? '{}') as { windows?: Record<string, unknown> })
      .windows;
  return { file, sessions, saved };
}

const pinned = {
  tabs: [{ pinned: true, url: 'https://a.example/' }],
  active: 0,
};
const plain = {
  tabs: [{ pinned: false, url: 'https://b.example/' }],
  active: 0,
};
const empty = { tabs: [], active: -1 };

describe('WindowSessions', () => {
  it('gives a surviving window’s tabs to the next one when slot 1 is gone', () => {
    const { sessions } = fileInMemory({ windows: { '2': plain } });
    expect(sessions.claim()).toEqual({ slot: '2', saved: plain });
    expect(sessions.claim()).toEqual({ slot: '1', saved: undefined });
  });

  it('drops a closed window again once a cancelled quit has lapsed', () => {
    vi.useFakeTimers();
    try {
      const { sessions, saved } = fileInMemory();
      sessions.claim();
      sessions.claim();
      sessions.save('1', pinned);
      sessions.save('2', plain);
      sessions.quitting();
      vi.advanceTimersByTime(QUIT_GRACE_MS);
      sessions.release('2');
      expect(saved()).toEqual({ '1': pinned });
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps every window’s tabs whichever saves first', () => {
    for (const order of [
      ['1', '2'],
      ['2', '1'],
    ]) {
      const { sessions, saved } = fileInMemory();
      sessions.claim();
      sessions.claim();
      for (const slot of order) {
        sessions.save(slot, slot === '1' ? pinned : plain);
      }
      expect(saved()).toEqual({ '1': pinned, '2': plain });
    }
  });

  it('keeps the first window’s tabs when the second saves none', () => {
    const { sessions, saved } = fileInMemory();
    sessions.claim();
    sessions.claim();
    sessions.save('1', pinned);
    sessions.save('2', empty);
    expect(saved()).toEqual({ '1': pinned, '2': empty });
  });

  it('gives each window its own tabs at the next start, in either close order', () => {
    for (const closing of [
      ['1', '2'],
      ['2', '1'],
    ]) {
      const first = fileInMemory();
      first.sessions.claim();
      first.sessions.claim();
      first.sessions.save('1', pinned);
      first.sessions.save('2', plain);
      first.sessions.quitting();
      for (const slot of closing) first.sessions.release(slot);
      const next = fileInMemory(JSON.parse(first.file.text ?? ''));
      expect(next.sessions.claim()).toEqual({ slot: '1', saved: pinned });
      expect(next.sessions.claim()).toEqual({ slot: '2', saved: plain });
    }
  });

  it('forgets a window closed beside others, but keeps the last one', () => {
    const { sessions, saved } = fileInMemory();
    sessions.claim();
    sessions.claim();
    sessions.save('1', pinned);
    sessions.save('2', plain);
    sessions.release('2');
    expect(saved()).toEqual({ '1': pinned });
    sessions.release('1');
    expect(saved()).toEqual({ '1': pinned });
    // A new window takes the freed slot with nothing in it.
    expect(sessions.claim()).toEqual({ slot: '1', saved: pinned });
  });

  it('reads the single list of older builds as the first window', () => {
    const { sessions } = fileInMemory(pinned);
    expect(sessions.claim()).toEqual({ slot: '1', saved: pinned });
    expect(sessions.claim()).toEqual({ slot: '2', saved: undefined });
  });

  it('writes again after a failed write, with every window in it', () => {
    const { sessions, file, saved } = fileInMemory();
    sessions.claim();
    sessions.claim();
    sessions.save('1', pinned);
    file.failNext = true;
    expect(() => sessions.save('2', plain)).toThrow('disk full');
    sessions.save('2', plain);
    expect(saved()).toEqual({ '1': pinned, '2': plain });
  });

  it('keeps a bounded number of windows', () => {
    const { sessions, saved } = fileInMemory();
    for (let at = 0; at <= MAX_SAVED_WINDOWS; at += 1) {
      const { slot } = sessions.claim();
      sessions.save(slot, plain);
    }
    expect(Object.keys(saved() ?? {})).toHaveLength(MAX_SAVED_WINDOWS);
  });
});
