import type { Page } from '@ariadne/contracts';
import type { Session, Shell } from '../shell.ts';
import { errorText } from '../error-text.ts';
import { dropTitleDraft, keepTitleDraft, titleDrafts } from './title-drafts.ts';

/** Whether the host says the page is gone for good (the trash was emptied). */
function isGone(reason: unknown): boolean {
  return /not found/i.test(errorText(reason));
}

/**
 * Pages this window holds edits for, and the list no longer shows: another
 * window put them (or a page above them) in the trash (#1386). Text typed
 * here is sent first, since the host takes text for a trashed page, and the
 * page closes after. A title still being typed can't be sent (the host
 * renames only live pages), so it is kept as a draft, which
 * `applyTitleDrafts` puts back once the page is restored. A text that still
 * can't be sent stays in memory and goes with the next save.
 */
export async function rescueRemoved(shell: Shell): Promise<void> {
  const known = (id: string) => shell.pages.some((p) => p.id === id);
  for (const [id, title] of [...shell.pendingRenames]) {
    if (known(id)) continue;
    keepTitleDraft(id, title);
    shell.pendingRenames.delete(id);
  }
  const { current } = shell;
  const gone: Session[] = [
    ...(current && !known(current.id) ? [current] : []),
    ...[...shell.unsaved].filter((session) => !known(session.id)),
  ];
  if (gone.length === 0) return;
  const results = await Promise.allSettled(
    gone.map((session) => session.batcher.flush()),
  );
  // Text the host could not take yet: keep it, unless the page is purged.
  const unsent = gone.filter((_session, i) => {
    const result = results[i];
    return result?.status === 'rejected' && !isGone(result.reason);
  });
  if (current && gone.includes(current)) {
    await shell.closePage(unsent.includes(current));
  }
  for (const session of gone) {
    if (session !== current && !unsent.includes(session)) {
      shell.dropSession(session);
    }
  }
}

/**
 * Gives pages that came back from the trash the title typed before it:
 * only the host's title is on the page now, and the draft is newer. Drafts
 * of pages still away stay. Returns the pages renamed.
 */
export async function applyTitleDrafts(
  shell: Shell,
  listed: readonly Page[],
): Promise<Page[]> {
  const drafts = titleDrafts();
  if (drafts.length === 0) return [];
  const back = new Map(listed.map((page) => [page.id, page]));
  const renamed: Page[] = [];
  for (const { id, title } of drafts) {
    const page = back.get(id);
    if (!page) continue;
    // Being typed here again: that one wins.
    if (shell.pendingRenames.has(id) || page.title === title) {
      dropTitleDraft(id);
      continue;
    }
    try {
      await shell.api.call('pages.rename', { id, title });
    } catch (error) {
      // The page left again (or the host is away): keep the title for later.
      if (isGone(error)) dropTitleDraft(id);
      continue;
    }
    dropTitleDraft(id);
    shell.renames.drop();
    renamed.push({ ...page, title });
  }
  return renamed;
}
