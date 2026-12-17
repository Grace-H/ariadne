import { describe, expect, it } from 'vitest';
import type { PaletteHit } from '../palette-hits.ts';
import { arrangeResults, groupStart, TOP_RESULT } from './result-groups.ts';

const row = (
  kind: PaletteHit['kind'],
  id: string,
  extra: Partial<PaletteHit> = {},
): PaletteHit => ({ kind, id, title: id, snippet: '', ...extra });

const shown = (hits: PaletteHit[]) =>
  hits.map((hit) => `${hit.section ?? '-'}: ${hit.id}`);

describe('arrangeResults', () => {
  const found = [
    row('task', 't1'),
    row('page', 'p1'),
    row('page', 'p2', { titleMatch: '\u0002p2\u0003' }),
    row('mail', 'm1'),
    row('site', 's1'),
    row('tab', 'tab1'),
  ];

  it('puts a page whose title matched on top, then each kind in its group', () => {
    const { hits } = arrangeResults(found, {
      tab: 'all',
      totals: {},
      words: 'p',
    });
    expect(shown(hits)).toEqual([
      `${TOP_RESULT}: p2`,
      'Pages: p1',
      'Tasks: t1',
      'Mail: m1',
      'Open tabs: tab1',
      'Sites: s1',
    ]);
  });

  it('prefers a command whose title starts as typed, then a typed task key', () => {
    const best = row('command', 'new-task', { best: true });
    const keyed = row('task', 't9', { key: 'T-9' });
    expect(
      arrangeResults([...found, keyed, best], {
        tab: 'all',
        totals: {},
        words: 'new',
      }).hits[0]?.id,
    ).toBe('new-task');
    expect(
      arrangeResults([...found, keyed], { tab: 'all', totals: {}, words: 't9' })
        .hits[0]?.id,
    ).toBe('t9');
  });

  it('says Show all once per tab where there are more than listed', () => {
    const { showAll } = arrangeResults(found, {
      tab: 'all',
      totals: { page: 14, task: 1, mail: 6, site: 3, tab: 1 },
      words: 'p',
    });
    expect([...showAll]).toEqual([
      ['Pages', { tab: 'page', count: 14 }],
      ['Mail', { tab: 'mail', count: 6 }],
      ['Open tabs', { tab: 'browser', count: 4 }],
    ]);
  });

  it('lists one kind without headings, but keeps open tabs and sites apart', () => {
    const pages = [row('page', 'p1', { section: 'Recent' })];
    expect(
      shown(arrangeResults(pages, { tab: 'page', totals: {}, words: '' }).hits),
    ).toEqual(['-: p1']);
    const browser = [row('tab', 'a'), row('site', 'b')];
    expect(
      shown(
        arrangeResults(browser, { tab: 'browser', totals: {}, words: '' }).hits,
      ),
    ).toEqual(['Open tabs: a', 'Sites: b']);
  });

  it('gives no top result before anything is typed', () => {
    const { hits } = arrangeResults(found, {
      tab: 'all',
      totals: {},
      words: ' ',
    });
    expect(hits.some((hit) => hit.section === TOP_RESULT)).toBe(false);
  });

  it('gives a single row no top result', () => {
    const { hits } = arrangeResults([row('page', 'p')], {
      tab: 'all',
      totals: {},
      words: '',
    });
    expect(shown(hits)).toEqual(['Pages: p']);
  });
});

describe('groupStart', () => {
  const hits = ['A', 'A', 'B', 'C', 'C'].map((section, index) =>
    row('page', String(index), { section }),
  );

  it('goes to the next or previous group’s first row, round the ends', () => {
    expect(groupStart(hits, 1, 1)).toBe(2);
    expect(groupStart(hits, 2, 1)).toBe(3);
    expect(groupStart(hits, 4, 1)).toBe(0);
    expect(groupStart(hits, 1, -1)).toBe(3);
    expect(groupStart(hits, 3, -1)).toBe(2);
  });

  it('stays put with one group', () => {
    expect(groupStart(hits.slice(0, 2), 1, 1)).toBe(1);
  });
});
