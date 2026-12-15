import { z } from 'zod';
import { MailStatus } from './mail.ts';

/** The longest signature kept for the account, in characters. */
export const MAX_MAIL_SIGNATURE_CHARS = 2000;

export const MailSignatureMethods = {
  /** Sets the account's signature; an empty one removes it. */
  'mail.setSignature': {
    params: z.strictObject({ text: z.string().max(MAX_MAIL_SIGNATURE_CHARS) }),
    result: MailStatus,
  },
} as const;
