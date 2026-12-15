import { describe, expect, it } from 'vitest';
import { applyLegacyStorage } from './apply.ts';

function memory(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('applyLegacyStorage', () => {
  it('copies every saved setting', () => {
    const storage = memory();
    applyLegacyStorage(storage, { a: '1', b: 'two' });
    expect(Object.fromEntries(storage.items)).toEqual({ a: '1', b: 'two' });
  });

  it('keeps what the new origin already holds', () => {
    const storage = memory({ a: 'new' });
    applyLegacyStorage(storage, { a: 'old', b: '2' });
    expect(Object.fromEntries(storage.items)).toEqual({ a: 'new', b: '2' });
  });

  it('ignores anything that is not a map of text', () => {
    const storage = memory();
    applyLegacyStorage(storage, null);
    applyLegacyStorage(storage, 'text');
    applyLegacyStorage(storage, { a: 1, b: null, c: 'ok' });
    expect(Object.fromEntries(storage.items)).toEqual({ c: 'ok' });
  });

  it('stops quietly when storage is full', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(() => applyLegacyStorage(storage, { a: '1', b: '2' })).not.toThrow();
  });
});
