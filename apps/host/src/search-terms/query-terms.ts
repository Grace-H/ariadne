import { parseSearchWords } from '@ariadne/database';

/** The words of a search, as the index splits them: letters and digits. */
export const typedWords = (input: string): string[] =>
  input.match(/[\p{L}\p{N}_]+/gu) ?? [];

/**
 * What a source looks for in typed search words, as the index splits them:
 * the shared grammar (`parseSearchWords`: `"a phrase"`, `-word`, `in:title`)
 * read once for pages, tasks, chats, runs, events and mail.
 */
export interface QueryTerms {
  /** Each plain word, as a word or the start of one. */
  words: string[];
  /** Each phrase's words, together and in order. */
  phrases: string[];
  /** Each word or phrase a hit must not hold. */
  excluded: string[];
  /** The words and phrases must be in the title. */
  titleOnly: boolean;
}

/** A phrase or excluded word as the index splits it: words, one space apart. */
const asWords = (text: string): string => typedWords(text).join(' ');

/** The terms of `input`; a phrase or word of only punctuation is left out. */
export function queryTerms(input: string): QueryTerms {
  const read = parseSearchWords(input.normalize('NFC'));
  return {
    words: typedWords(read.words),
    phrases: read.phrases.map(asWords).filter(Boolean),
    excluded: read.excluded.map(asWords).filter(Boolean),
    titleOnly: read.titleOnly,
  };
}

/**
 * Whether the text holds nothing to look for, at most `in:title`: a search
 * then lists the newest. Text with no word in it (only punctuation) is not
 * blank: it finds nothing.
 */
export function noTerms(input: string): boolean {
  const { words, phrases, excluded } = parseSearchWords(input);
  return words === '' && phrases.length + excluded.length === 0;
}

/** `text` as one FTS5 phrase, quotes in it doubled. */
export const quotedPhrase = (text: string): string =>
  `"${text.replaceAll('"', '""')}"`;

/**
 * The FTS5 query for `positives` (each word `"w"*` or near words), the
 * excluded words left out with `NOT`, and, for `in:title` and a table
 * with a `column` of titles, all of it kept to that column. Undefined
 * when nothing positive is asked for. Without modifiers it is the
 * positives joined by a space, as it always was.
 */
export function ftsQuery(
  positives: readonly string[],
  { excluded, titleOnly }: Pick<QueryTerms, 'excluded' | 'titleOnly'>,
  column?: string,
  glue = ' ',
): string | undefined {
  if (positives.length === 0) return undefined;
  const without =
    excluded.length > 0
      ? ` NOT (${excluded.map(quotedPhrase).join(' OR ')})`
      : '';
  const wanted =
    without === '' || positives.length === 1
      ? positives.join(glue)
      : `(${positives.join(' AND ')})`;
  const query = `${wanted}${without}`;
  return titleOnly && column ? `{${column}} : (${query})` : query;
}
