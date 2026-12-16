import { describe, expect, it } from 'vitest';
import { readSearch, withFound, withoutSettled } from './read-search.ts';
import { readSearchDay } from './search-dates.ts';
import { localDay } from '@ariadne/contracts';

// Friday 11 December 2026, in the morning.
const now = new Date(2026, 11, 11, 9, 30);
const cave = { id: 'p-cave', name: 'Cave' };
const caveGame = { id: 'p-cave-game', name: 'Cave Game' };
const garden = { id: 'p-garden', name: 'Garden' };
const projects = [cave, caveGame, garden];

const read = (text: string) => readSearch(text, { dated: { projects, now } });
const day = (text: string) => {
  const found = readSearchDay(text.split(' '), now);
  return found && localDay(found.day);
};

describe('readSearchDay', () => {
  it('reads named days and weekdays, looking back', () => {
    expect(day('today')).toBe('2026-12-11');
    expect(day('yesterday')).toBe('2026-12-10');
    expect(day('tomorrow')).toBe('2026-12-12');
    expect(day('friday')).toBe('2026-12-11');
    expect(day('monday')).toBe('2026-12-07');
    expect(day('sat')).toBe('2026-12-05');
  });

  it('reads weeks, months and years, this, last and next', () => {
    expect(day('this week')).toBe('2026-12-07');
    expect(day('last week')).toBe('2026-11-30');
    expect(day('next week')).toBe('2026-12-14');
    expect(day('this month')).toBe('2026-12-01');
    expect(day('last month')).toBe('2026-11-01');
    expect(day('last year')).toBe('2025-01-01');
  });

  it('reads counted days and calendar dates', () => {
    expect(day('3 days ago')).toBe('2026-12-08');
    expect(day('2 weeks ago')).toBe('2026-11-27');
    expect(day('10d')).toBe('2026-12-01');
    expect(day('1w')).toBe('2026-12-04');
    expect(day('in 3 days')).toBe('2026-12-14');
    expect(day('2026-02-03')).toBe('2026-02-03');
    expect(day('14 dec')).toBe('2025-12-14');
    expect(day('dec 1')).toBe('2026-12-01');
    expect(day('14 december 2027')).toBe('2027-12-14');
    expect(day('march 2026')).toBe('2026-03-01');
  });

  it('reads nothing that is not a day', () => {
    expect(day('plan')).toBeUndefined();
    expect(day('last')).toBeUndefined();
    expect(day('3 days')).toBeUndefined();
    expect(day('2026-02-30')).toBeUndefined();
    expect(day('0d')).toBeUndefined();
  });

  it('says when a further word could still change the day', () => {
    expect(readSearchDay(['14', 'dec'], now)?.open).toBe(true);
    expect(readSearchDay(['14', 'dec', 'plan'], now)).toMatchObject({
      count: 2,
      open: false,
    });
    expect(readSearchDay(['monday'], now)?.open).toBe(false);
  });
});

describe('readSearch', () => {
  it('reads kinds by their words, settled at once', () => {
    expect(read('page:')).toEqual({
      found: [{ filters: { kind: 'page' }, start: 0, end: 5, settled: true }],
      words: '',
    });
    expect(read('plan Tasks:').found[0]?.filters).toEqual({ kind: 'task' });
    for (const [word, kind] of [
      ['mail:', 'mail'],
      ['chat:', 'chat'],
      ['file:', 'file'],
      ['web:', 'web'],
      ['tabs:', 'tab'],
      ['sites:', 'web'],
    ]) {
      expect(read(word!).found[0]?.filters).toEqual({ kind });
    }
    expect(read('note: page').found).toEqual([]);
  });

  it('keeps words typed straight after a kind', () => {
    expect(read('page:plan cave')).toEqual({
      found: [{ filters: { kind: 'page' }, start: 0, end: 5, settled: true }],
      words: 'plan cave',
    });
  });

  it('reads #Project, the longest name, once nothing longer can come', () => {
    expect(read('#garden plan')).toEqual({
      found: [
        {
          filters: { project: garden },
          start: 0,
          end: 7,
          settled: true,
        },
      ],
      words: 'plan',
    });
    // `Cave Game` may still come: read, but not settled.
    expect(read('#cave ').found).toEqual([
      { filters: { project: cave }, start: 0, end: 5, settled: false },
    ]);
    expect(read('#cave plan').found[0]).toMatchObject({
      filters: { project: cave },
      settled: true,
    });
    expect(read('#Cave Game ').found[0]).toMatchObject({
      filters: { project: caveGame },
      settled: true,
    });
    // The next word is still being typed: it may be `Game`.
    expect(read('#cave g').found[0]?.settled).toBe(false);
    expect(read('#cave ga').found[0]?.settled).toBe(false);
    expect(read('#cave game').found[0]).toMatchObject({
      filters: { project: caveGame },
      settled: false,
    });
    // No space yet: the name may go on.
    expect(read('#garden').found[0]?.settled).toBe(false);
    expect(read('#gard plan')).toEqual({ found: [], words: '#gard plan' });
  });

  it('reads after: and before: with a day, as typed', () => {
    expect(read('after:monday plan')).toEqual({
      found: [
        {
          filters: { after: { day: '2026-12-07', words: 'monday' } },
          start: 0,
          end: 12,
          settled: true,
        },
      ],
      words: 'plan',
    });
    expect(read('before: last week ').found[0]).toMatchObject({
      filters: { before: { day: '2026-11-30', words: 'last week' } },
      settled: true,
    });
    // `14 dec` may still get a year.
    expect(read('after:14 dec ').found[0]?.settled).toBe(false);
    expect(read('after:14 dec 2025 ').found[0]).toMatchObject({
      filters: { after: { day: '2025-12-14' } },
      settled: true,
    });
  });

  it('keeps a year typed one key at a time', () => {
    const text = 'after:14 dec 2024 plan';
    const settledAt = [...text]
      .map((_, at) => text.slice(0, at + 1))
      .filter((typed) => read(typed).found[0]?.settled);
    // Only once the year is typed in full and a space follows it.
    expect(settledAt[0]).toBe('after:14 dec 2024 ');
    expect(read(text)).toEqual({
      found: [
        {
          filters: { after: { day: '2024-12-14', words: '14 dec 2024' } },
          start: 0,
          end: 17,
          settled: true,
        },
      ],
      words: 'plan',
    });
  });

  it('leaves a started day out of the words, narrowing nothing', () => {
    expect(read('plan after:')).toEqual({ found: [], words: 'plan' });
    expect(read('plan before:la')).toEqual({ found: [], words: 'plan' });
  });

  it('lets a later filter of a name win', () => {
    const { found } = read('page: task: #garden ');
    expect(withFound({ kind: 'mail' }, found)).toEqual({
      kind: 'task',
      project: garden,
    });
  });

  it('reads no filters in text past its limit', () => {
    const long = `page: ${'x'.repeat(1_000)}`;
    expect(read(long).found).toEqual([]);
  });
});

describe('readSearch words', () => {
  it('reads a phrase once its closing quote and a space are typed', () => {
    const text = 'plan "lantern festival" ';
    const { found, words } = read(text);
    expect(words).toBe('plan');
    expect(found).toEqual([
      {
        filters: { phrases: ['lantern festival'] },
        start: 5,
        end: 23,
        settled: true,
      },
    ]);
  });

  it('narrows by a phrase while it is typed, never settling an open quote', () => {
    for (const text of ['"lantern', '"lantern fest', '"lantern festival"']) {
      const { found, words } = read(text);
      expect(found).toHaveLength(1);
      expect(found[0]?.settled).toBe(false);
      expect(found[0]?.filters).toEqual({
        phrases: [text.replaceAll('"', '')],
      });
      expect(words).toBe('');
    }
    expect(read('plan "').found).toEqual([]);
    expect(read('plan ""').words).toBe('plan');
  });

  it('reads -word and -"phrase" as left out, and keeps hyphens inside words', () => {
    const { found, words } = read('plan -boss -"big boss" well-known -5 - x ');
    expect(words).toBe('plan well-known -5 - x');
    expect(found.map((each) => each.filters)).toEqual([
      { excluded: ['boss'] },
      { excluded: ['big boss'] },
    ]);
    expect(found.every((each) => each.settled)).toBe(true);
    // Not settled until a space says the word is finished.
    expect(read('plan -bo').found[0]?.settled).toBe(false);
  });

  it('reads in:title, and puts several phrases and words together', () => {
    const { found } = read('in:title "a b" "c d" -x -y ');
    expect(
      withFound(
        {},
        found.filter((each) => each.settled),
      ),
    ).toEqual({
      titleOnly: true,
      phrases: ['a b', 'c d'],
      excluded: ['x', 'y'],
    });
    expect(read('in:title').found[0]?.settled).toBe(false);
  });

  it('reads words typed one key at a time without a step standing still', () => {
    const text = 'plan "lantern fest" -boss in:title #cave after:last week x';
    for (let at = 1; at <= text.length; at += 1) {
      const typed = text.slice(0, at);
      const { found, words } = read(typed);
      // Every step reads the same text whole: nothing is dropped or doubled.
      expect(found.every((each) => each.end > each.start)).toBe(true);
      expect(words.length).toBeLessThanOrEqual(typed.length);
    }
  });

  it('reads only the words without dates, projects and kinds', () => {
    const { found, words } = readSearch('page: #cave after:friday "a b" -c');
    expect(words).toBe('page: #cave after:friday');
    expect(found.map((each) => each.filters)).toEqual([
      { phrases: ['a b'] },
      { excluded: ['c'] },
    ]);
  });
});

describe('withoutSettled', () => {
  it('takes settled filters out of the text and moves the caret with it', () => {
    const text = 'plan page: cave';
    const { found } = read(text);
    expect(withoutSettled(text, found, text.length)).toEqual({
      text: 'plan cave',
      caret: 9,
    });
    expect(withoutSettled(text, found, 2)).toEqual({
      text: 'plan cave',
      caret: 2,
    });
  });

  it('keeps filters still being typed', () => {
    const text = 'plan #cave ';
    const { found } = read(text);
    expect(withoutSettled(text, found, text.length).text).toBe(text);
  });
});
