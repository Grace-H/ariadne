/**
 * Page titles typed here that could not be saved because another window put
 * the page in the trash first (#1386). The host renames only live pages, so
 * the title waits on this computer, through a restart, until the page is
 * back in the list.
 */

const KEY = 'ariadne.titleDrafts';
/** Drafts of pages nobody restores go after this long. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_DRAFTS = 50;

export interface TitleDraft {
  id: string;
  title: string;
  /** When it was kept, in milliseconds. */
  at: number;
}

function isDraft(value: unknown): value is TitleDraft {
  if (typeof value !== 'object' || value === null) return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.id === 'string' &&
    typeof draft.title === 'string' &&
    typeof draft.at === 'number'
  );
}

/** The kept drafts, newest last; storage that is unreadable holds none. */
export function titleDrafts(
  storage: Storage = localStorage,
  now = Date.now(),
): TitleDraft[] {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isDraft)
      .filter((draft) => now - draft.at < MAX_AGE_MS)
      .slice(-MAX_DRAFTS);
  } catch {
    return [];
  }
}

function write(drafts: TitleDraft[], storage: Storage): void {
  try {
    if (drafts.length === 0) storage.removeItem(KEY);
    else storage.setItem(KEY, JSON.stringify(drafts.slice(-MAX_DRAFTS)));
  } catch {
    // Storage full or off: the title is lost, as it was before drafts.
  }
}

/** Keeps `title` as the draft for page `id`, replacing an older one. */
export function keepTitleDraft(
  id: string,
  title: string,
  storage: Storage = localStorage,
  now = Date.now(),
): void {
  const others = titleDrafts(storage, now).filter((draft) => draft.id !== id);
  write([...others, { id, title, at: now }], storage);
}

/** Forgets the draft of page `id`. */
export function dropTitleDraft(
  id: string,
  storage: Storage = localStorage,
): void {
  const drafts = titleDrafts(storage);
  const rest = drafts.filter((draft) => draft.id !== id);
  if (rest.length !== drafts.length) write(rest, storage);
}
