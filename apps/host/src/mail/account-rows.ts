import { MailSignIn, type MailAccount } from '@ariadne/contracts';
import { eq, ne } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import {
  mailAccounts,
  mailFolders,
  mailMessages,
  mailUnsubscribes,
} from '../db/mail-schema.ts';
import { accountKey, changeScheduledAccount } from './store-writes.ts';

const ACCOUNT_ID = 1;

/** The stored account, with what syncing remembers about its folders. */
export interface StoredAccount extends MailAccount {
  uidValidity: string | null;
  syncedAt: string | null;
  /** The Sent folder's path at the last check; null without one. */
  sentFolder: string | null;
  sentUidValidity: string | null;
  signature: string;
}

/** The stored account, if one is connected. */
export function readAccount(db: WorkspaceDb): StoredAccount | undefined {
  const row = db
    .select()
    .from(mailAccounts)
    .where(eq(mailAccounts.id, ACCOUNT_ID))
    .get();
  if (!row) return undefined;
  const { host, port, user, uidValidity, syncedAt, smtpHost, smtpPort } = row;
  const smtp =
    smtpHost !== null && smtpPort !== null
      ? { host: smtpHost, port: smtpPort }
      : null;
  const signIn = MailSignIn.safeParse(row.signIn).data ?? 'password';
  const { sentFolder, sentUidValidity, signature } = row;
  return {
    host,
    port,
    user,
    smtp,
    signIn,
    uidValidity,
    syncedAt,
    sentFolder,
    sentUidValidity,
    signature,
  };
}

/** Keeps the account's signature; an empty one removes it. */
export function saveSignature(db: WorkspaceDb, text: string): void {
  db.update(mailAccounts)
    .set({ signature: text })
    .where(eq(mailAccounts.id, ACCOUNT_ID))
    .run();
}

/** Keeps `account` in place of any other, and drops the old messages. */
export function writeAccount(
  db: WorkspaceDb,
  { smtp, ...account }: MailAccount,
): void {
  const before = readAccount(db);
  // The same mailbox signed in again keeps its signature.
  const signature =
    before && accountKey(before) === accountKey(account)
      ? before.signature
      : '';
  db.transaction((tx) => {
    tx.delete(mailMessages).run();
    tx.delete(mailFolders).run();
    changeScheduledAccount(tx, before, { ...account, smtp });
    tx.delete(mailAccounts).run();
    // The same mailbox signed in again keeps what it unsubscribed from.
    tx.delete(mailUnsubscribes)
      .where(ne(mailUnsubscribes.account, accountKey(account)))
      .run();
    tx.insert(mailAccounts)
      .values({
        id: ACCOUNT_ID,
        ...account,
        smtpHost: smtp?.host ?? null,
        smtpPort: smtp?.port ?? null,
        uidValidity: null,
        syncedAt: null,
        sentFolder: null,
        sentUidValidity: null,
        signature,
      })
      .run();
  });
}
