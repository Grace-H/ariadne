import { MailReplyHead } from '@ariadne/contracts';

/** A stored draft head, or null when there is none or it no longer reads. */
export function headOf(json: string | null): MailReplyHead | null {
  if (json === null) return null;
  try {
    return MailReplyHead.safeParse(JSON.parse(json)).data ?? null;
  } catch {
    // Written by the mail store as JSON; a broken one counts as none.
    return null;
  }
}
