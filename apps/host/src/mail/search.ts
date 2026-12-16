import {
  inSpan,
  MATCH_END,
  MATCH_START,
  type MailFolder,
  type MailSearchHit,
  type MailSummary,
  type SearchSpan,
} from '@ariadne/contracts';
import { noTerms } from '../search-terms/query-terms.ts';
import {
  fold,
  foldedTerms,
  foldedWords as words,
  holdsExcluded,
  holdsPositives,
  type FoldedTerms,
} from '../search-terms/word-match.ts';

/** Most of a kept body's text a search reads; the start says most. */
const BODY_CHARS = 20_000;
/** Characters of text shown before and after the first match. */
const SNIPPET_CONTEXT = 40;

/** A word, its accents included however they are written. */
const WORD = /[\p{L}\p{M}\p{N}_]+/gu;

/** The folded words of a message's subject and sender, then its summary's. */
interface KnownWords {
  header: readonly string[];
  /** The subject alone, which `in:title` reads. */
  subject: readonly string[];
  summary: readonly string[];
}

/**
 * Each message's folded words, kept while the message object lives: the
 * store keeps its list between searches, and folding every header and
 * summary again took about 10 ms of a search that matched few (#891).
 */
const knownWords = new WeakMap<MailSummary, KnownWords>();

function wordsOf(message: MailSummary): KnownWords {
  let found = knownWords.get(message);
  if (!found) {
    const { subject, from, summary } = message;
    found = {
      header: [subject, from.name, from.address].flatMap(words),
      subject: words(subject),
      summary: words(summary ?? ''),
    };
    knownWords.set(message, found);
  }
  return found;
}

/**
 * `text` with each word that starts with a typed word marked, cut to the
 * part around the first one when `cut` is set.
 */
export function markWords(
  text: string,
  typed: readonly string[],
  cut = false,
): string {
  // Mail can hold the marker characters itself: they would fake marks.
  const clean = text.replaceAll(MATCH_START, '').replaceAll(MATCH_END, '');
  let marked = '';
  let at = 0;
  let first = -1;
  for (const match of clean.matchAll(WORD)) {
    const word = match[0];
    const folded = fold(word);
    if (!typed.some((each) => folded.startsWith(each))) continue;
    if (first < 0) first = match.index;
    marked += `${clean.slice(at, match.index)}${MATCH_START}${word}${MATCH_END}`;
    at = match.index + word.length;
  }
  marked += clean.slice(at);
  if (!cut || first < 0) return marked;
  // The first mark starts at `first` in `marked` too: nothing before it moved.
  const start = whole(marked, Math.max(0, first - SNIPPET_CONTEXT), -1);
  const end = whole(
    marked,
    marked.indexOf(MATCH_END, first) + 1 + SNIPPET_CONTEXT,
    1,
  );
  const piece = marked.slice(start, end);
  // A cut must not split a mark: drop an unclosed one at the end.
  const open = piece.lastIndexOf(MATCH_START);
  const shown =
    open > piece.lastIndexOf(MATCH_END) ? piece.slice(0, open) : piece;
  return `${start > 0 ? '…' : ''}${shown.trim()}${end < marked.length ? '…' : ''}`;
}

/** `at`, moved by `step` when it would cut a character such as an emoji in two. */
function whole(text: string, at: number, step: 1 | -1): number {
  const code = text.charCodeAt(at);
  return code >= 0xdc00 && code <= 0xdfff ? at + step : at;
}

/** What a mail search looks for, and where. */
export interface MailQuery extends SearchSpan {
  query: string;
  limit: number;
}

/**
 * Messages in `messages` (the inbox and browsed folders, newest first) that arrived in the
 * query's span with every word of `query` at the start of a word in their
 * subject, sender, triage summary or kept body text (`text`). Those found
 * by subject or sender come first; each group stays newest first. With no
 * words, the newest messages in the span. A message kept in several
 * folders (same Message-ID) is one hit: the match comes from whichever copy
 * matches, the hit names the copy to open (the Inbox's when there is one).
 * The cost is linear in `messages` by design: the copy is chosen before the
 * limit applies.
 */
export function searchMail(
  messages: readonly MailSummary[],
  { query, limit, ...span }: MailQuery,
  {
    text,
    conversationOf = (id) => id,
    placeOf = () => null,
  }: {
    /** An opened message's text, if the host keeps it. */
    text: (id: number) => string | undefined;
    /** The conversation a message is in: one hit each. */
    conversationOf?: (id: number) => number;
    /** The name of the folder a message is in, null for the inbox. */
    placeOf?: (folder: MailFolder) => string | null;
  },
): MailSearchHit[] {
  const terms = foldedTerms(query);
  const typed = [...terms.words, ...terms.phraseWords.flat()];
  const asked = terms.words.length + terms.phraseWords.length > 0;
  // A query with text but no word (only punctuation, or only `-word`) finds
  // nothing; an empty one lists the newest.
  if (!asked && !noTerms(query)) return [];
  const inside = messages.filter((message) => inSpan(message.date, span));
  const copyToOpen = preferredCopy(inside);
  const byHeader = new Map<number, MailSearchHit>();
  const byText = new Map<number, MailSearchHit>();
  for (const message of inside) {
    if (byHeader.size >= limit) break;
    const { id, folder, from, subject, date, seen } = copyToOpen(message);
    const key = conversationOf(id);
    if (byHeader.has(key)) continue;
    const sender = from.name || from.address;
    const hit = {
      id,
      folder,
      from,
      subject,
      date,
      seen,
      place: placeOf(folder),
    };
    if (!asked) {
      byHeader.set(key, { ...hit, snippet: sender });
      continue;
    }
    // The words and cached text are this copy's; the hit above names the copy to open.
    const found = foundIn(
      message,
      { terms, typed, text },
      byText.size < limit && !byText.has(key),
    );
    if (found?.by === 'header') {
      byHeader.set(key, { ...hit, snippet: markWords(sender, typed) });
      byText.delete(key);
    } else if (found) {
      byText.set(key, {
        ...hit,
        snippet: found.snippet ? `${sender}: ${found.snippet}` : sender,
      });
    }
  }
  return [...byHeader.values(), ...byText.values()].slice(0, limit);
}

/** Pick the row to open within one account before applying the limit.
 * Gmail's All Mail copy can sort ahead of the Inbox copy.
 */
function preferredCopy(messages: readonly MailSummary[]) {
  const preferred = new Map<string, MailSummary>();
  for (const message of messages) {
    const { messageId, folder } = message;
    if (messageId && (!preferred.has(messageId) || folder === 'inbox'))
      preferred.set(messageId, message);
  }
  return (message: MailSummary) =>
    (message.messageId && preferred.get(message.messageId)) || message;
}

/** What a search asks of each message. */
interface Asked {
  terms: FoldedTerms;
  /** The words to mark: plain words and those of phrases. */
  typed: readonly string[];
  text: (id: number) => string | undefined;
}

/**
 * How `message` matches: by its subject or sender, or by its summary or
 * kept text (read only when `wantText`), with the snippet; undefined when
 * it doesn't, or holds a `-word`.
 */
function foundIn(
  message: MailSummary,
  { terms, typed, text }: Asked,
  wantText: boolean,
): { by: 'header' } | { by: 'text'; snippet: string } | undefined {
  const known = wordsOf(message);
  if (holdsPositives(terms, terms.titleOnly ? known.subject : known.header)) {
    const banned = leftOut(
      terms,
      known,
      readIfBanning(terms, text, message.id),
    );
    return banned ? undefined : { by: 'header' };
  }
  if (terms.titleOnly || !wantText) return undefined;
  const snippet = textSnippet(
    message,
    { terms, typed },
    known,
    text(message.id),
  );
  return snippet === undefined ? undefined : { by: 'text', snippet };
}

/** A message's kept text, read only when a `-word` could be in it. */
function readIfBanning(
  terms: FoldedTerms,
  text: (id: number) => string | undefined,
  id: number,
): string | undefined {
  return terms.excludedWords.length > 0 && !terms.titleOnly
    ? text(id)
    : undefined;
}

/**
 * Whether a message holds a `-word` (or, for `in:title`, its subject
 * does), which leaves it out however it matched.
 */
function leftOut(
  terms: FoldedTerms,
  known: KnownWords,
  kept: string | undefined,
): boolean {
  if (terms.excludedWords.length === 0) return false;
  if (terms.titleOnly) return holdsExcluded(terms, known.subject);
  return holdsExcluded(
    terms,
    known.header,
    known.summary,
    words(kept?.slice(0, BODY_CHARS) ?? ''),
  );
}

/**
 * The marked words of a message found by its summary or kept text, or
 * undefined when not every typed word is in it, or a `-word` is.
 */
function textSnippet(
  { summary }: Pick<MailSummary, 'summary'>,
  { terms, typed }: Pick<Asked, 'terms' | 'typed'>,
  known: KnownWords,
  kept: string | undefined,
): string | undefined {
  const { header, summary: folded } = known;
  if (kept === undefined && !holdsPositives(terms, header, folded))
    return undefined;
  // One line each: the palette shows the snippet on one.
  const body = [summary ?? '', kept?.slice(0, BODY_CHARS) ?? ''].map((part) =>
    part.replace(/\s+/g, ' '),
  );
  if (!holdsPositives(terms, header, body.flatMap(words))) return undefined;
  if (leftOut(terms, known, kept)) return undefined;
  const matched = body.find((part) =>
    words(part).some((each) => typed.some((word) => each.startsWith(word))),
  );
  return matched === undefined ? '' : markWords(matched, typed, true);
}
