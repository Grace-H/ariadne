/*
 * Telling a plan's usage limit from other errors, in what an ACP tool
 * (Gemini CLI, Antigravity CLI, Copilot CLI) says when it stops a turn: it
 * reports no usage windows, only an error. The text is untrusted, so only
 * its first characters are read, with no regular expression, and every
 * loop moves forward on each pass.
 */

/** Most characters of an error read. */
const MAX_SCAN = 2_000;
/** Most characters after "reset" or "retry" that are read for a time. */
const MAX_TIME_PART = 120;
/** A reset further off than this is not believed. */
const MAX_AHEAD_MS = 31 * 24 * 3_600_000;
/** A wait this short is a retry, not a plan that is out. */
const SHORT_RETRY_MS = 60_000;

/** Words that say a plan's quota or limit is used up. */
const LIMIT_WORDS = [
  'usage limit',
  'rate limit',
  'quota',
  'resource_exhausted',
  'resource exhausted',
  'limit reached',
  'reached your',
  'exhausted your capacity',
  'premium request',
  'too many requests',
];

/** Words of errors that pass by themselves: a retry soon, not a limit. */
const SHORT_WORDS = [
  'overloaded',
  'unavailable',
  'econnreset',
  'econnrefused',
  'enotfound',
  'etimedout',
  'network',
  'timed out',
  'timeout',
  'socket',
  'fetch failed',
];

/** Words that point to when the plan is back. */
const WHEN_WORDS = [
  'reset',
  'retry',
  'try again',
  'available again',
  'resume',
  'until',
];

const UNIT_MS: Record<string, number> = {
  d: 86_400_000,
  day: 86_400_000,
  days: 86_400_000,
  h: 3_600_000,
  hr: 3_600_000,
  hrs: 3_600_000,
  hour: 3_600_000,
  hours: 3_600_000,
  m: 60_000,
  min: 60_000,
  mins: 60_000,
  minute: 60_000,
  minutes: 60_000,
  s: 1_000,
  sec: 1_000,
  secs: 1_000,
  second: 1_000,
  seconds: 1_000,
};

const isDigit = (char: string | undefined): boolean =>
  char !== undefined && char >= '0' && char <= '9';
const isLetter = (char: string | undefined): boolean =>
  char !== undefined && char.toLowerCase() !== char.toUpperCase();

/** What a limit error said: when the plan is back, if it said so safely. */
export interface LimitError {
  /** As `toISOString` writes it; null when no time could be read. */
  resetsAt: string | null;
}

/** The digits (and dots) at `at`, and where they end. */
function numberAt(text: string, at: number, end: number) {
  let next = at;
  while (next < end && (isDigit(text[next]) || text[next] === '.')) next += 1;
  return { value: Number(text.slice(at, next)), next };
}

/** The unit word at `at` (after spaces), lower case, and where it ends. */
function unitAt(text: string, at: number, end: number) {
  let next = at;
  while (text[next] === ' ') next += 1;
  let unit = '';
  while (next < end && isLetter(text[next]) && unit.length < 10) {
    unit += text[next]?.toLowerCase();
    next += 1;
  }
  return { unit, next };
}

/**
 * The time a duration written as "3h50m12s" or "2 hours 5 minutes" adds up
 * to, in milliseconds, starting at `from` in `text`: the first run of
 * number-and-unit pairs. Undefined when none follows.
 */
function durationAfter(text: string, from: number): number | undefined {
  const end = Math.min(text.length, from + MAX_TIME_PART);
  let total = 0;
  let found = false;
  let at = from;
  while (at < end) {
    if (!isDigit(text[at])) {
      // Past the first pair only spaces and commas join the next one.
      if (found && text[at] !== ' ' && text[at] !== ',') break;
      at += 1;
      continue;
    }
    const count = numberAt(text, at, end);
    const word = unitAt(text, count.next, end);
    at = word.next;
    const ms = UNIT_MS[word.unit];
    if (ms === undefined || !Number.isFinite(count.value)) {
      if (found) break;
      continue;
    }
    total += count.value * ms;
    found = true;
  }
  return found ? total : undefined;
}

/** An ISO time in the stretch after `from`, as milliseconds since 1970. */
function timestampAfter(text: string, from: number): number | undefined {
  const end = Math.min(text.length, from + MAX_TIME_PART);
  for (let at = from; at + 16 < end; at += 1) {
    if (!isDigit(text[at]) || text[at + 4] !== '-' || text[at + 10] !== 'T')
      continue;
    let stop = at;
    while (stop < end && text[stop] !== ' ' && stop - at < 30) stop += 1;
    while (stop > at && '.,;)'.includes(text[stop - 1] ?? 'x')) stop -= 1;
    const word = text.slice(at, stop);
    // No zone written: read it as UTC, not the computer's time.
    const tail = word.slice(11);
    const zoned =
      word.endsWith('Z') || tail.includes('+') || tail.includes('-')
        ? word
        : `${word}Z`;
    const time = Date.parse(zoned);
    if (Number.isFinite(time)) return time;
    at = stop;
  }
  return undefined;
}

/** When the plan is back, from the words after a "reset" or "retry". */
function resetIn(text: string, now: Date): number | undefined {
  const lower = text.toLowerCase();
  for (const word of WHEN_WORDS) {
    const at = lower.indexOf(word);
    if (at < 0) continue;
    const from = at + word.length;
    const stamp = timestampAfter(text, from);
    if (stamp !== undefined) return stamp;
    const wait = durationAfter(lower, from);
    if (wait !== undefined) return now.getTime() + wait;
  }
  return undefined;
}

/**
 * Whether `text`, an error a tool ended a turn with, says the plan is out
 * of usage, and when it is back if it says so. Overloaded, network and
 * short "try again in a few seconds" errors are not limits: null.
 */
export function limitError(
  text: string,
  now: Date = new Date(),
): LimitError | null {
  const scanned = text.slice(0, MAX_SCAN);
  const lower = scanned.toLowerCase();
  if (!LIMIT_WORDS.some((word) => lower.includes(word))) return null;
  // "Overloaded" is the service, not the plan; unless the plan is named.
  if (
    SHORT_WORDS.some((word) => lower.includes(word)) &&
    !lower.includes('quota') &&
    !lower.includes('usage limit')
  )
    return null;
  const at = resetIn(scanned, now);
  if (at === undefined) return { resetsAt: null };
  const wait = at - now.getTime();
  // A time already past, or one too far off to believe, is no time at all.
  if (wait <= 0 || wait > MAX_AHEAD_MS) return { resetsAt: null };
  if (wait <= SHORT_RETRY_MS) return null;
  return { resetsAt: new Date(at).toISOString() };
}
