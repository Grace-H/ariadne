import { describe, expect, it } from 'vitest';
import { ChipSet } from './chip-set.ts';

const garden = { id: 'p-garden', name: 'Garden' };

describe('ChipSet', () => {
  it('keeps chips in the order they were set, a set one moving last', () => {
    const set = new ChipSet();
    set.set({ kind: 'page', project: garden });
    set.set({ kind: 'task' });
    expect(set.order).toEqual(['project', 'kind']);
    expect(set.filters).toEqual({ kind: 'task', project: garden });
  });

  it('puts back the chip taken off last while the box is unchanged', () => {
    const set = new ChipSet();
    set.set({ kind: 'mail' });
    set.set({ project: garden });
    set.take('kind', 'plan');
    expect(set.filters).toEqual({ project: garden });
    expect(set.undo('plan and more')).toBeUndefined();
    expect(set.undo('plan')).toBe('kind');
    expect(set.filters).toEqual({ kind: 'mail', project: garden });
    expect(set.order).toEqual(['project', 'kind']);
    // Once only.
    expect(set.undo('plan')).toBeUndefined();
  });

  it('adds phrases and excluded words to one chip each, taking them off together', () => {
    const set = new ChipSet();
    set.set({ phrases: ['a b'] });
    set.set({ excluded: ['x'], phrases: ['c', 'a b'] });
    set.set({ excluded: ['y'], titleOnly: true });
    expect(set.filters).toEqual({
      phrases: ['a b', 'c'],
      excluded: ['x', 'y'],
      titleOnly: true,
    });
    expect(set.order).toEqual(['phrases', 'excluded', 'titleOnly']);
    set.take('phrases', '');
    expect(set.filters).toEqual({ excluded: ['x', 'y'], titleOnly: true });
    expect(set.undo('')).toBe('phrases');
    expect(set.filters.phrases).toEqual(['a b', 'c']);
  });

  it('forgets everything when cleared', () => {
    const set = new ChipSet();
    set.set({ kind: 'web' });
    set.take('kind', '');
    set.clear();
    expect(set.undo('')).toBeUndefined();
    expect(set.filters).toEqual({});
  });

  it('keeps a chip where it stood when its value is changed in place', () => {
    const set = new ChipSet();
    set.set({ after: { day: '2026-12-01', words: 'a' } });
    set.set({ titleOnly: true });
    set.set({ after: { day: '2026-12-08', words: 'b' } }, { inPlace: true });
    expect(set.order).toEqual(['after', 'titleOnly']);
    expect(set.filters.after?.words).toBe('b');
    set.set({ after: { day: '2026-12-09', words: 'c' } });
    expect(set.order).toEqual(['titleOnly', 'after']);
  });

  it('takes one word off a list, and the whole filter once it was the last', () => {
    const set = new ChipSet();
    set.set({ excluded: ['x', 'y'] });
    set.takeItem('excluded', 'x', 'text');
    expect(set.filters.excluded).toEqual(['y']);
    expect(set.undo('text')).toBe('excluded');
    expect(set.filters.excluded).toEqual(['y', 'x']);
    set.takeItem('excluded', 'y', '');
    set.takeItem('excluded', 'x', '');
    expect(set.filters).toEqual({});
    expect(set.order).toEqual([]);
  });
});
