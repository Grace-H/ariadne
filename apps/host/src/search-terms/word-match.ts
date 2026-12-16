import { queryTerms, type QueryTerms } from './query-terms.ts';

/**
 * The search words checked in plain text, for sources an index doesn't
 * hold (mail kept in memory, run titles): the same rules the FTS5 queries
 * state: a word is a word or the start of one, a phrase is its words
 * together and in order, an excluded word is a whole word.
 */

const MARKS = /\p{M}/gu;
const WORD = /[\p{L}\p{M}\p{N}_]+/gu;

/** `word` in lower case without accents, so `lea` finds Léa. */
export const fold = (word: string): string =>
  word.normalize('NFD').replace(MARKS, '').toLowerCase();

/** The folded words of `text`, the way search splits what is typed. */
export const foldedWords = (text: string): string[] =>
  (text.match(WORD) ?? []).map(fold);

/** The terms of `input` with every word folded, as `foldedWords` reads text. */
export interface FoldedTerms extends QueryTerms {
  /** Each phrase as folded words. */
  phraseWords: string[][];
  /** Each excluded word or phrase as folded words. */
  excludedWords: string[][];
}

export function foldedTerms(input: string): FoldedTerms {
  const terms = queryTerms(input);
  return {
    ...terms,
    words: terms.words.map(fold),
    phraseWords: terms.phrases.map(foldedWords),
    excludedWords: terms.excluded.map(foldedWords),
  };
}

/** Whether `phrase` runs through `list`, its last word possibly cut short. */
function holdsRun(
  list: readonly string[],
  phrase: readonly string[],
  whole: boolean,
): boolean {
  const last = phrase.length - 1;
  for (let at = 0; at + phrase.length <= list.length; at += 1) {
    const found = phrase.every((word, n) => {
      const each = list[at + n] ?? '';
      return n === last && !whole ? each.startsWith(word) : each === word;
    });
    if (found) return true;
  }
  return false;
}

/** Whether every typed word starts a word in one of `lists`, and every phrase runs through one. */
export function holdsPositives(
  { words, phraseWords }: Pick<FoldedTerms, 'words' | 'phraseWords'>,
  ...lists: (readonly string[])[]
): boolean {
  return (
    words.every((word) =>
      lists.some((list) => list.some((each) => each.startsWith(word))),
    ) &&
    phraseWords.every((phrase) =>
      lists.some((list) => holdsRun(list, phrase, false)),
    )
  );
}

/** Whether any excluded word or phrase is in `lists`, as whole words. */
export function holdsExcluded(
  { excludedWords }: Pick<FoldedTerms, 'excludedWords'>,
  ...lists: (readonly string[])[]
): boolean {
  return excludedWords.some((phrase) =>
    lists.some((list) => holdsRun(list, phrase, true)),
  );
}

/** Whether a title passes `in:title` and the rest: all the words, none excluded. */
export function titlePasses(terms: FoldedTerms, title: string): boolean {
  const words = foldedWords(title);
  return holdsPositives(terms, words) && !holdsExcluded(terms, words);
}
