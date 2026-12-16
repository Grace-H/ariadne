/**
 * The question typed in the sidebar's Ask box and not sent yet (#1222), kept
 * for each project so it is there again after switching projects or
 * restarting the app. Only drafts that hold text are kept, a few of them.
 */
import { z } from 'zod';

/** Where the drafts are kept between launches. */
export const ASK_DRAFTS_KEY = 'ariadne:ask-drafts';

/** Longest draft kept and sent from the box. */
export const MAX_ASK_CHARS = 4_000;

/** Most drafts kept; the one written longest ago goes first. */
const MAX_DRAFTS = 50;

const Drafts = z.record(z.string().max(100), z.string().max(MAX_ASK_CHARS));

function read(storage: Pick<Storage, 'getItem'>): Record<string, string> {
  try {
    const parsed = Drafts.safeParse(
      JSON.parse(storage.getItem(ASK_DRAFTS_KEY) ?? '{}'),
    );
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/** The draft kept for `key`, a project's id or `all`; empty when there is none. */
export function askDraft(
  storage: Pick<Storage, 'getItem'>,
  key: string,
): string {
  return read(storage)[key] ?? '';
}

/** Keeps `text` as the draft for `key`; an empty one removes it. */
export function keepAskDraft(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  key: string,
  text: string,
): void {
  const drafts = read(storage);
  delete drafts[key];
  if (text.trim()) drafts[key] = text.slice(0, MAX_ASK_CHARS);
  const kept = Object.entries(drafts).slice(-MAX_DRAFTS);
  try {
    storage.setItem(ASK_DRAFTS_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Not kept, but the question still sends.
  }
}
