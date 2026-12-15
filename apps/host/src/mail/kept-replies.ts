import type { MailReplyHead } from '@ariadne/contracts';
import { asc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  mailDrafts,
  mailKeptReplies,
  mailMessages,
} from '../db/mail-schema.ts';
import { subjectFor } from './assist.ts';
import { headOf } from './draft-head.ts';
import type { Tx } from './store-writes.ts';

/**
 * The connected account as `mail_kept_replies.account` names it: the
 * expression the trigger `mail_messages_keep_draft` (migration 0134) uses.
 */
const CURRENT_ACCOUNT = sql`(SELECT json_array(lower(host), port, user) FROM mail_accounts LIMIT 1)`;

type KeptReply = typeof mailKeptReplies.$inferSelect;

/**
 * Settles the reply and forward drafts kept when their messages left the
 * store, at the first check after (#1397). A draft of the account checked
 * whose message is stored again (the same Message-ID after a renumbered
 * folder or a reconnect) goes back on it; every other one becomes new mail
 * in the Drafts list, to the same people, with the user's words, so none
 * waits where the user can't reach it. Runs inside the check's own
 * transaction, after its rows are written, so the table holds nothing
 * between checks. Returns how many became new mail.
 */
export function settleKeptReplies(tx: Tx, now: string): number {
  const kept = tx
    .select({
      reply: mailKeptReplies,
      ours: sql<number>`coalesce(${mailKeptReplies.account} = ${CURRENT_ACCOUNT}, 0)`,
    })
    .from(mailKeptReplies)
    .orderBy(asc(mailKeptReplies.id))
    .all();
  let drafted = 0;
  for (const { reply, ours } of kept) {
    if (!(ours === 1 && putBack(tx, reply))) {
      tx.insert(mailDrafts).values(asNewMail(reply, now)).run();
      drafted += 1;
    }
    tx.delete(mailKeptReplies).where(eq(mailKeptReplies.id, reply.id)).run();
  }
  return drafted;
}

/**
 * Puts a kept draft back on a stored copy of its message that has none;
 * true when the draft is on it now (or was already, as after a move that
 * failed and put the message back).
 */
function putBack(tx: Tx, reply: KeptReply): boolean {
  if (reply.messageId === '') return false;
  const rows = tx
    .select({ id: mailMessages.id, draft: mailMessages.draft })
    .from(mailMessages)
    .where(eq(mailMessages.messageId, reply.messageId))
    // The inbox's copy before Sent's, as conversations show it.
    .orderBy(sql`${mailMessages.folder} = 'sent'`, asc(mailMessages.id))
    .all();
  if (rows.some((row) => row.draft === reply.draft)) return true;
  const free = rows.find((row) => row.draft === null);
  if (!free) return false;
  tx.update(mailMessages)
    .set({ draft: reply.draft, draftHead: reply.draftHead })
    .where(eq(mailMessages.id, free.id))
    .run();
  return true;
}

/** A kept reply as new mail: its people, a Re: or Fwd: subject, the user's words. */
function asNewMail(
  reply: KeptReply,
  updatedAt: string,
): typeof mailDrafts.$inferInsert {
  const head: MailReplyHead = headOf(reply.draftHead) ?? {
    kind: 'reply',
    to: reply.fromAddress,
    cc: '',
    bcc: '',
  };
  return {
    id: randomUUID(),
    to: head.to,
    cc: head.cc,
    bcc: head.bcc,
    subject: subjectFor(head.kind, reply.subject),
    text: reply.draft,
    writtenBy: head.writtenBy ?? null,
    updatedAt,
  };
}
