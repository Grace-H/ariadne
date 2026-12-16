import { describe, expect, it } from 'vitest';
import {
  dropIndex,
  moveView,
  nudgeView,
  orderViews,
  splitBar,
} from './bar-order.ts';

const ALL = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];

describe('orderViews', () => {
  it('keeps the usual order when nothing was saved', () => {
    expect(orderViews(ALL, [])).toEqual(ALL);
  });

  it('puts saved views first and the rest after them in their usual order', () => {
    expect(orderViews(ALL, ['c', 'a'])).toEqual([
      'c',
      'a',
      'b',
      'd',
      'e',
      'f',
      'g',
      'h',
      'i',
    ]);
  });

  it('skips ids the project does not have and repeated ids', () => {
    expect(orderViews(['a', 'b', 'c'], ['x', 'c', 'c', 'a'])).toEqual([
      'c',
      'a',
      'b',
    ]);
  });
});

describe('splitBar', () => {
  it('holds seven on the bar and the rest behind the menu', () => {
    expect(splitBar(ALL)).toEqual({
      bar: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      more: ['h', 'i'],
    });
  });

  it('has nothing behind the menu when the bar is not full', () => {
    expect(splitBar(['a', 'b'])).toEqual({ bar: ['a', 'b'], more: [] });
  });
});

describe('moveView', () => {
  it('moves a view to an index of the new list', () => {
    expect(moveView(ALL, 'a', 2).slice(0, 4)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveView(ALL, 'd', 0).slice(0, 2)).toEqual(['d', 'a']);
  });

  it('clamps past the end to last and ignores an unknown id', () => {
    expect(moveView(ALL, 'a', 99).at(-1)).toBe('a');
    expect(moveView(ALL, 'zzz', 0)).toEqual(ALL);
  });

  it('keeps every view once', () => {
    expect([...moveView(ALL, 'e', 1)].sort()).toEqual(ALL);
  });
});

describe('dropIndex', () => {
  it('drops before or after a view', () => {
    expect(dropIndex(ALL, 'a', { before: 'd' })).toBe(2);
    expect(dropIndex(ALL, 'a', { after: 'd' })).toBe(3);
    expect(dropIndex(ALL, 'g', { before: 'b' })).toBe(1);
  });

  it('changes nothing when a view lands where it is', () => {
    expect(dropIndex(ALL, 'b', { before: 'c' })).toBeUndefined();
    expect(dropIndex(ALL, 'b', { after: 'a' })).toBeUndefined();
  });

  it('sends a bar view behind the menu and pulls one onto the bar', () => {
    const toMenu = moveView(ALL, 'a', dropIndex(ALL, 'a', { side: 'more' })!);
    expect(splitBar(toMenu).more[0]).toBe('a');
    expect(splitBar(toMenu).bar).toEqual(['b', 'c', 'd', 'e', 'f', 'g', 'h']);
    const toBar = moveView(ALL, 'i', dropIndex(ALL, 'i', { side: 'bar' })!);
    expect(splitBar(toBar).bar).toContain('i');
    expect(splitBar(toBar).more).toEqual(['g', 'h']);
  });

  it('ignores a target that is gone', () => {
    expect(dropIndex(ALL, 'a', { before: 'nope' })).toBeUndefined();
  });
});

describe('nudgeView', () => {
  it('moves a view one place, across the line too', () => {
    expect(nudgeView(ALL, 'b', -1)?.slice(0, 2)).toEqual(['b', 'a']);
    expect(splitBar(nudgeView(ALL, 'g', 1)!).bar.at(-1)).toBe('h');
  });

  it('stops at both ends', () => {
    expect(nudgeView(ALL, 'a', -1)).toBeUndefined();
    expect(nudgeView(ALL, 'i', 1)).toBeUndefined();
    expect(nudgeView(ALL, 'zzz', 1)).toBeUndefined();
  });
});
