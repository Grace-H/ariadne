import { describe, expect, it } from 'vitest';
import { createFoldSet } from './fold-set.ts';

function store(start: Record<string, string> = {}) {
  const data = new Map(Object.entries(start));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe('createFoldSet', () => {
  it('folds and unfolds, and says when nothing changed', () => {
    const folds = createFoldSet('k', { window: store(), shared: store() });
    expect(folds.set('a', true)).toBe(true);
    expect(folds.set('a', true)).toBe(false);
    expect(folds.has('a')).toBe(true);
    expect(folds.set('a', false)).toBe(true);
    expect(folds.has('a')).toBe(false);
  });

  it('keeps each window its own folds but starts a new one from the last change', () => {
    const shared = store();
    const first = createFoldSet('k', { window: store(), shared });
    first.set('a', true);
    const second = createFoldSet('k', { window: store(), shared });
    expect(second.has('a')).toBe(true);
    second.set('a', false);
    second.set('b', true);
    // The first window still has its own folds.
    const again = createFoldSet('k', { window: store(), shared });
    expect(again.has('a')).toBe(false);
    expect(first.has('a')).toBe(true);
    expect(first.has('b')).toBe(false);
  });

  it('ignores stored text that is not a list of ids', () => {
    const folds = createFoldSet('k', {
      window: store({ k: '{"a":1}' }),
      shared: store({ k: '"b"' }),
    });
    expect(folds.has('b')).toBe(false);
    expect([...folds.ids]).toEqual([]);
  });

  it('forgets pages that are gone', () => {
    const win = store();
    const folds = createFoldSet('k', { window: win, shared: store() });
    folds.set('a', true);
    folds.set('b', true);
    folds.prune((id) => id === 'a');
    expect([...folds.ids]).toEqual(['a']);
    expect(win.getItem('k')).toBe('["a"]');
  });
});
