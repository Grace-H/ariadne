import { describe, expect, it } from 'vitest';
import { ftsQuery, noTerms, queryTerms } from './query-terms.ts';
import { foldedTerms, titlePasses } from './word-match.ts';

describe('queryTerms', () => {
  it('splits the grammar into the index’s words', () => {
    expect(queryTerms('plan "Lantern, festival!" -Boss in:title')).toEqual({
      words: ['plan'],
      phrases: ['Lantern festival'],
      excluded: ['boss'],
      titleOnly: true,
    });
  });

  it('leaves out a phrase or word of only symbols', () => {
    expect(queryTerms('"!!" -"?" a')).toEqual({
      words: ['a'],
      phrases: [],
      excluded: [],
      titleOnly: false,
    });
  });

  it('says when there is nothing to look for, symbols being something', () => {
    expect(noTerms('')).toBe(true);
    expect(noTerms('  in:title ')).toBe(true);
    expect(noTerms('-*"')).toBe(false);
    expect(noTerms('-boss')).toBe(false);
    expect(noTerms('"a b"')).toBe(false);
  });
});

describe('ftsQuery', () => {
  const none = { excluded: [], titleOnly: false };

  it('joins the positives as it always did without modifiers', () => {
    expect(ftsQuery(['"a"*', '"b"*'], none)).toBe('"a"* "b"*');
    expect(ftsQuery([], { excluded: ['x'], titleOnly: false })).toBeUndefined();
  });

  it('leaves out words with NOT and keeps all to a title column', () => {
    expect(
      ftsQuery(['"a"*'], { excluded: ['x', 'y z'], titleOnly: false }),
    ).toBe('"a"* NOT ("x" OR "y z")');
    expect(
      ftsQuery(['"a"*', '"b"*'], { excluded: ['x'], titleOnly: true }, 'title'),
    ).toBe('{title} : (("a"* AND "b"*) NOT ("x"))');
    // No column of titles: in:title can't narrow.
    expect(ftsQuery(['"a"*'], { excluded: [], titleOnly: true })).toBe('"a"*');
  });
});

describe('titlePasses', () => {
  it('holds every word and phrase and none excluded, folding accents', () => {
    const terms = foldedTerms('caf "lantern fest" -boss');
    expect(titlePasses(terms, 'Café lantern festival')).toBe(true);
    expect(titlePasses(terms, 'Café festival lantern')).toBe(false);
    expect(titlePasses(terms, 'Café lantern festival Boss')).toBe(false);
    expect(titlePasses(terms, 'Café lantern festival bosses')).toBe(true);
  });
});
