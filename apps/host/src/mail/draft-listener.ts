import type { MailReplyDraft } from '@ariadne/contracts';
import type { WorkspaceDb } from '../db/index.ts';
import { subjectFor } from './assist.ts';
import type { StoredMessage } from './store.ts';

/**
 * Hears that a message's reply draft was set or dropped, whichever part of
 * the host did it. `reply` is null once the draft is gone, and undefined
 * when there is a draft whose kind and fields were never saved (the AI's).
 */
export type DraftListener = (
  id: number,
  reply: MailReplyDraft | null | undefined,
) => void;
const listeners = new WeakMap<WorkspaceDb, DraftListener>();

/** Has `listener` told of every draft change made in `db`'s mail store. */
export function listenToDrafts(db: WorkspaceDb, listener: DraftListener): void {
  listeners.set(db, listener);
}

/** Tells `db`'s listener what `row`'s reply draft is now. */
export function tellDraftChange(
  db: WorkspaceDb,
  row: StoredMessage | undefined,
): void {
  const tell = listeners.get(db);
  if (!tell || !row) return;
  const { draft, draftHead } = row;
  tell(
    row.id,
    draft === null
      ? null
      : draftHead
        ? {
            ...draftHead,
            draft,
            subject: subjectFor(draftHead.kind, row.subject),
          }
        : undefined,
  );
}
