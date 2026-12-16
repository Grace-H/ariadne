// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { breakdownLines, createCountBadge, countText } from './count-badge.ts';

function setup(title = '') {
  const host = document.createElement('button');
  host.title = title;
  const badge = createCountBadge(host, 'row');
  const pill = () => host.querySelector<HTMLElement>('.count')!;
  return { host, badge, pill };
}

describe('count badge', () => {
  it('shows a bright pill for what waits on the user', () => {
    const t = setup();
    t.badge.set({ kind: 'waiting', value: 3, words: '3 things need you' });
    expect(t.pill().hidden).toBe(false);
    expect(t.pill().textContent).toBe('3');
    expect(t.pill().classList.contains('count-waiting')).toBe(true);
    expect(t.pill().classList.contains('count-open')).toBe(false);
    expect(t.host.getAttribute('aria-description')).toBe('3 things need you');
  });

  it('shows a quiet number for open items', () => {
    const t = setup();
    t.badge.set({ kind: 'open', value: 4, words: '4 tasks left today' });
    expect(t.pill().classList.contains('count-open')).toBe(true);
    expect(t.pill().classList.contains('count-waiting')).toBe(false);
  });

  it('changes kind in place and shows nothing at zero', () => {
    const t = setup();
    t.badge.set({ kind: 'open', value: 4, words: 'four' });
    t.badge.set({ kind: 'waiting', value: 1, words: 'one' });
    expect(t.pill().classList.contains('count-waiting')).toBe(true);
    expect(t.pill().classList.contains('count-open')).toBe(false);
    t.badge.set({ kind: 'waiting', value: 0, words: 'none' });
    expect(t.pill().hidden).toBe(true);
    expect(t.host.hasAttribute('aria-description')).toBe(false);
    t.badge.set(undefined);
    expect(t.pill().hidden).toBe(true);
  });

  it('keeps 99+ narrow', () => {
    expect(countText(99)).toBe('99');
    expect(countText(100)).toBe('99+');
  });

  it('adds the breakdown to the tooltip and takes it off again', () => {
    const t = setup('Needs you (Ctrl Shift U)');
    t.badge.set({
      kind: 'waiting',
      value: 3,
      words: '3 things need you',
      breakdown: ['2 in Ariadne', '1 in Game'],
    });
    expect(t.host.title).toBe(
      'Needs you (Ctrl Shift U)\n2 in Ariadne\n1 in Game',
    );
    t.badge.set({
      kind: 'waiting',
      value: 1,
      words: '1 thing needs you',
      breakdown: ['1 in Game'],
    });
    expect(t.host.title).toBe('Needs you (Ctrl Shift U)\n1 in Game');
    t.badge.set(undefined);
    expect(t.host.title).toBe('Needs you (Ctrl Shift U)');
  });

  it('gives a row with no tooltip the count in words', () => {
    const t = setup();
    t.badge.set({ kind: 'open', value: 2, words: '2 tasks left today' });
    expect(t.host.title).toBe('2 tasks left today');
    t.badge.set(undefined);
    expect(t.host.title).toBe('');
  });

  it('cuts a long breakdown', () => {
    const lines = Array.from({ length: 9 }, (_, i) => `line ${i}`);
    expect(breakdownLines(lines)).toEqual([
      'line 0',
      'line 1',
      'line 2',
      'line 3',
      'line 4',
      'and 4 more',
    ]);
    expect(breakdownLines(['a', 'b'])).toEqual(['a', 'b']);
  });
});
