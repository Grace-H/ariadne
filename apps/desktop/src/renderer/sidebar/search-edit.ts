/**
 * Editing a smart section (#1227): the question about what it looks for,
 * filled in with what it does now, and the change that saves the answer. The
 * sidebar's menu, Edit sidebar and Settings all ask it the same way.
 */
import type { SidebarChange, SidebarPart } from '@ariadne/contracts';
import { askPartTarget } from './add-part-dialog.ts';

type SearchPart = Extract<SidebarPart, { type: 'search' }>;

/**
 * Asks what `part` should look for. Resolves with the change that saves it,
 * or undefined when cancelled; the keyboard goes back to `opener`.
 */
export async function askSearchEdit(
  part: SearchPart,
  opener: HTMLElement,
): Promise<SidebarChange | undefined> {
  const target = await askPartTarget({
    type: 'search',
    initial: {
      title: part.title,
      kind: part.kind,
      words: part.words,
      since: part.since,
    },
    pages: [],
    views: [],
    parts: [],
    opener,
  });
  return target && { action: 'edit', part: part.id, ...target };
}
