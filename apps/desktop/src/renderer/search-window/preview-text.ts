import type {
  CalendarEventDetails,
  ConversationMessage,
  MailMessage,
  RunEvent,
} from '@ariadne/contracts';
import type { FilteredQuery } from '../search-filters/filter-bar.ts';

/**
 * What the search window's preview shows for one result (#1698): a title,
 * a line about it (who, when, where) and its text as lines. Every kind
 * becomes the same shape here, so one pane draws them all, read-only.
 */
export interface PreviewDoc {
  title: string;
  meta: string;
  lines: string[];
}

/** Most lines a preview keeps, and the longest a line may be. */
export const MAX_PREVIEW_LINES = 400;
export const MAX_PREVIEW_LINE_CHARS = 600;

/** The text as preview lines: capped, with runs of blank lines made one. */
export function previewLines(text: string): string[] {
  const lines: string[] = [];
  for (const raw of text.split('\n')) {
    if (lines.length >= MAX_PREVIEW_LINES) break;
    const line = raw.trimEnd().slice(0, MAX_PREVIEW_LINE_CHARS);
    if (line === '' && (lines.length === 0 || lines.at(-1) === '')) continue;
    lines.push(line);
  }
  while (lines.at(-1) === '') lines.pop();
  return lines;
}

/** A page or task: its title, and its text as the host's Markdown. */
export function documentPreview(
  title: string,
  meta: string,
  markdown: string,
): PreviewDoc {
  return { title, meta, lines: previewLines(markdown) };
}

/** A message: who wrote it and when, then its text. */
export function mailPreview(
  message: Pick<MailMessage, 'subject' | 'from' | 'date' | 'text'>,
  when: string,
): PreviewDoc {
  const { name, address } = message.from;
  const from = name && name !== address ? `${name} <${address}>` : address;
  return {
    title: message.subject || '(No subject)',
    meta: `${from} · ${when}`,
    lines: previewLines(message.text),
  };
}

/** A chat: the questions and replies in order, each under who said it. */
export function chatPreview(
  title: string,
  messages: readonly Pick<ConversationMessage, 'role' | 'text'>[],
): PreviewDoc {
  const parts: string[] = [];
  for (const message of messages) {
    if (!message.text.trim()) continue;
    parts.push(message.role === 'user' ? 'You' : 'Assistant', message.text, '');
  }
  return { title, meta: 'Chat', lines: previewLines(parts.join('\n')) };
}

/** What a run's event says in words; undefined for those that say none. */
function runEventText(event: RunEvent): string | undefined {
  switch (event.kind) {
    case 'user':
      return `You: ${event.text}`;
    case 'text':
    case 'note':
    case 'remembered':
      return event.text;
    case 'result':
      return event.text;
    case 'tool':
      return `${event.name} ${event.input}`;
    case 'toolResult':
      return event.text;
    default:
      return undefined;
  }
}

/** A run: its prompt, what the agent wrote and said at the end, in order. */
export function runPreview(
  title: string,
  meta: string,
  events: readonly RunEvent[],
): PreviewDoc {
  const parts = events.flatMap((event) => {
    const text = runEventText(event);
    return text?.trim() ? [text, ''] : [];
  });
  return { title, meta, lines: previewLines(parts.join('\n')) };
}

/** An event: when and where, who is invited, then its description. */
export function eventPreview(
  event: CalendarEventDetails,
  when: string,
): PreviewDoc {
  const parts = [
    event.location && `Where: ${event.location}`,
    event.organizer && `Organiser: ${event.organizer}`,
    event.attendees.length > 0 && `Invited: ${event.attendees.join(', ')}`,
    event.description && `\n${event.description}`,
  ].filter((part): part is string => typeof part === 'string' && part !== '');
  return {
    title: event.title,
    meta: when,
    lines: previewLines(parts.join('\n')),
  };
}

/** A line found inside a file: the lines the search kept of it. */
export function filePreview(
  title: string,
  place: string,
  snippet: string,
): PreviewDoc {
  return { title, meta: place, lines: previewLines(snippet) };
}

/**
 * The words a preview marks: those typed and each exact phrase, never what
 * was left out. Duplicates and one-letter words (which would mark most of
 * a text) are dropped; a few are enough to mark.
 */
export function previewTerms({ words, filters }: FilteredQuery): string[] {
  const typed = words
    .split(/\s+/)
    .map((word) => word.replace(/^["+]+|["]+$/g, ''))
    .filter((word) => word.length >= 2 && !word.startsWith('-'));
  const terms = [...(filters.phrases ?? []), ...typed].filter(
    (term) => term.trim().length >= 2,
  );
  return [...new Set(terms)].slice(0, 8);
}

/** Folds A to Z only, so every index stays where it is in the original. */
function fold(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.charCodeAt(0);
    out += code >= 65 && code <= 90 ? String.fromCharCode(code + 32) : char;
  }
  return out;
}

/** A piece of a line, marked when it is a match. */
export interface PreviewPart {
  text: string;
  match: boolean;
}

/**
 * Splits `line` into plain and matched parts. A match is a term at the
 * start of a word, as the host matches. The cost is the line's length times
 * the terms, both capped; no regular expression reads the text.
 */
export function markLine(
  line: string,
  terms: readonly string[],
): PreviewPart[] {
  if (terms.length === 0 || line === '') return [{ text: line, match: false }];
  const folded = fold(line);
  const lowered = terms.map(fold);
  const parts: PreviewPart[] = [];
  let plain = 0;
  let at = 0;
  while (at < line.length) {
    let longest = 0;
    const startsWord = at === 0 || !/[\p{L}\p{N}]/u.test(line[at - 1] ?? '');
    if (startsWord)
      for (const term of lowered)
        if (term.length > longest && folded.startsWith(term, at))
          longest = term.length;
    if (longest === 0) {
      at += 1;
      continue;
    }
    if (at > plain) parts.push({ text: line.slice(plain, at), match: false });
    parts.push({ text: line.slice(at, at + longest), match: true });
    at += longest;
    plain = at;
  }
  if (plain < line.length)
    parts.push({ text: line.slice(plain), match: false });
  return parts;
}

/** The first line a term marks, or 0 when none does. */
export function firstMatchLine(
  lines: readonly string[],
  terms: readonly string[],
): number {
  const found = lines.findIndex((line) =>
    markLine(line, terms).some((part) => part.match),
  );
  return Math.max(0, found);
}
