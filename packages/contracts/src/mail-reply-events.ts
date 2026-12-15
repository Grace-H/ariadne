import { z } from 'zod';
import { MailMessageId, MailReplyHead, MailReplyText } from './mail.ts';

/** A saved reply or forward as every window shows it. */
export const MailReplyDraft = MailReplyHead.extend({
  subject: z.string(),
  draft: MailReplyText,
});
export type MailReplyDraft = z.infer<typeof MailReplyDraft>;

/** Sent to every client. */
export const MailReplyEvents = [
  /** A saved reply or forward, or null once the draft is gone. */
  z.object({
    type: z.literal('event'),
    event: z.literal('mail.replyChanged'),
    data: z.object({ id: MailMessageId, reply: MailReplyDraft.nullable() }),
  }),
] as const;
