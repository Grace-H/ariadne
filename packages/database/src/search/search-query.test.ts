import { describe, expect, it } from 'vitest';
import {
  parseSearch,
  parseSearchWords,
  searchQueryOf,
  searchText,
} from './search-query.ts';

// Friday 11 December 2026, in the morning.
const now = new Date(2026, 11, 11, 9, 30);
const cave = { id: 'p-cave', name: 'Cave' };
const caveGame = { id: 'p-cave-game', name: 'Cave Game' };
const options = { projects: [cave, caveGame], now };

describe('parseSearch', () => {
  it('reads words, phrases, excluded words, title only, kind, project and days', () => {
    expect(
      parseSearch(
        'plan "lantern festival" -boss in:title page: #cave game after:last week before:dec 1',
        options,
      ),
    ).toEqual({
      words: 'plan',
      phrases: ['lantern festival'],
      excluded: ['boss'],
      titleOnly: true,
      kind: 'page',
      project: caveGame,
      after: { day: '2026-11-30', words: 'last week' },
      before: { day: '2026-12-01', words: 'dec 1' },
    });
  });

  it('reads every word of a text, finished or not', () => {
    expect(parseSearch('"lantern fest', options).phrases).toEqual([
      'lantern fest',
    ]);
    expect(parseSearch('a -b', options).excluded).toEqual(['b']);
  });

  it('reads plain text as words alone, as old saved searches are', () => {
    expect(parseSearch('  weekly   plan ', options)).toEqual({
      words: 'weekly plan',
      phrases: [],
      excluded: [],
      titleOnly: false,
    });
  });

  it('reads no more than 500 characters', () => {
    const long = parseSearch(`${'a '.repeat(400)}`, options);
    expect(long.words.length).toBeLessThanOrEqual(500);
  });

  it('makes progress on hostile text', () => {
    for (const text of [
      '"'.repeat(300),
      '-'.repeat(300),
      '- "-" -"',
      '#'.repeat(400),
    ]) {
      expect(() => parseSearch(text, options)).not.toThrow();
    }
  });
});

describe('searchText', () => {
  const texts = [
    'plan',
    'plan "lantern festival"',
    'plan "a b" "c" -boss -"big boss" in:title',
    'task: #Cave Game after:friday',
    'page: before:last month after:2026-02-03',
    '-boss in:title run: #Cave after:this week before:today',
    '',
  ];
  for (const text of texts) {
    it(`writes back what it reads: ${text || 'nothing'}`, () => {
      const query = parseSearch(text, options);
      expect(parseSearch(searchText(query), options)).toEqual(query);
    });
  }

  it('writes the words, then the rest', () => {
    expect(
      searchText({
        words: 'plan',
        phrases: ['lantern festival'],
        excluded: ['boss'],
        titleOnly: true,
        kind: 'task',
        project: cave,
        after: { day: '2026-12-07', words: 'monday' },
      }),
    ).toBe('plan "lantern festival" -boss in:title task: #Cave after:monday');
  });

  it('drops quotes inside a phrase, which could not be read back', () => {
    expect(searchText({ phrases: ['say "hi"'] })).toBe('"say  hi"');
  });
});

describe('parseSearchWords', () => {
  it('reads what a source can look for, leaving the rest as words', () => {
    expect(
      parseSearchWords('plan #cave "lantern festival" -boss in:title'),
    ).toEqual({
      words: 'plan #cave',
      phrases: ['lantern festival'],
      excluded: ['boss'],
      titleOnly: true,
    });
  });
});

describe('searchQueryOf with a sort', () => {
  it('carries the sort the window chose, and none by default', () => {
    expect(searchQueryOf({}, 'lantern')).not.toHaveProperty('sort');
    expect(searchQueryOf({}, 'lantern', 'changed').sort).toBe('changed');
    // A sort is no typed word: the text of the search does not change.
    expect(searchText(searchQueryOf({}, 'lantern', 'oldest'))).toBe('lantern');
  });
});
