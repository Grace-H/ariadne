import { z } from 'zod';
import {
  MailMessageId,
  MailMethods,
  MailReplyHead,
  MailReplyText,
} from './mail.ts';

/** A saved reply or forward as every window shows it. */
export const MailReplyDraft = MailReplyHead.extend({
  subject: z.string(),
  draft: MailReplyText,
});
export type MailReplyDraft = z.infer<typeof MailReplyDraft>;

/** A reply or forward that went out, and who the server refused. */
export type MailReplySent = z.infer<
  (typeof MailMethods)['mail.send']['result']
>;

/** Sent to every client. */
export const MailReplyEvents = [
  /** A saved reply or forward, or null once the draft is gone. */
  z.object({
    type: z.literal('event'),
    event: z.literal('mail.replyChanged'),
    data: z.object({ id: MailMessageId, reply: MailReplyDraft.nullable() }),
  }),
] as const;
