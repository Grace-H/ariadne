import {
  PEEK_EXCERPT_CHARS,
  type PagePeek,
  type PageVersionAuthor,
} from '@ariadne/contracts';
import { activityTime } from '../../task-activity/activity-text.ts';

/** What the peek card says about a page, as plain text lines. */
export interface PeekWords {
  /** The start of the page's text, or why there is none. */
  excerpt: string;
  /** Whether the page has text: an empty one shows its note quietly. */
  empty: boolean;
  /** Who changed it and when, such as `Changed by You and an agent · Edited 5 min ago`. */
  people: string;
  /** The counts that are not zero, such as `1,204 words · 2 backlinks`. */
  counts: string;
}

const WHO: Record<PageVersionAuthor, string> = {
  user: 'you',
  ai: 'the assistant',
  agent: 'an agent',
};

/** `You`, `You and an agent`, `You, the assistant and an agent`. */
function names(editors: readonly PageVersionAuthor[]): string {
  const words = editors.map((author) => WHO[author]);
  const last = words.pop();
  return words.length === 0 ? (last ?? '') : `${words.join(', ')} and ${last}`;
}

function counted(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
}

/**
 * The words of a peek, from what the host answered. Zero counts are left
 * out (nothing shows at zero), except the words of a page with none.
 */
export function peekWords(peek: PagePeek, now = new Date()): PeekWords {
  const empty = peek.excerpt === '';
  const counts = [
    counted(peek.words, 'word'),
    ...(peek.subpages > 0 ? [counted(peek.subpages, 'subpage')] : []),
    ...(peek.backlinks > 0 ? [counted(peek.backlinks, 'backlink')] : []),
    ...(peek.openComments > 0
      ? [counted(peek.openComments, 'open comment')]
      : []),
  ];
  const edited = `Edited ${activityTime(peek.updatedAt, now)}`;
  return {
    excerpt: empty
      ? 'No text yet.'
      : peek.excerpt + (peek.excerpt.length >= PEEK_EXCERPT_CHARS ? '…' : ''),
    empty,
    people:
      peek.editors.length > 0
        ? `Changed by ${names(peek.editors)} · ${edited}`
        : edited,
    counts: counts.join(' · '),
  };
}
