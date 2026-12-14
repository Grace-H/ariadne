import type { MailAccount } from '@ariadne/contracts';
import { and, eq } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { mailUnsubscribes } from '../db/mail-schema.ts';
import { accountKey } from './store-writes.ts';

/**
 * The lists the connected account has unsubscribed from, by the list's key
 * (see `listKey`). The store keeps them across a sign-in to the same mailbox
 * and drops them for another one or on disconnect.
 */
export class UnsubscribedLists {
  readonly #db: WorkspaceDb;
  readonly #account: () =>
    Pick<MailAccount, 'host' | 'port' | 'user'> | undefined;

  constructor(
    db: WorkspaceDb,
    account: () => Pick<MailAccount, 'host' | 'port' | 'user'> | undefined,
  ) {
    this.#db = db;
    this.#account = account;
  }

  /** When the account unsubscribed from list `key`, if it did. */
  at(key: string): string | undefined {
    const account = this.#account();
    if (!account) return undefined;
    return this.#db
      .select()
      .from(mailUnsubscribes)
      .where(
        and(
          eq(mailUnsubscribes.account, accountKey(account)),
          eq(mailUnsubscribes.key, key),
        ),
      )
      .get()?.unsubscribedAt;
  }

  /**
   * Remembers a successful unsubscribe and returns the date kept: a second
   * save of the same list (two windows) keeps the first.
   */
  remember(key: string, unsubscribedAt: string): string {
    const account = this.#account();
    if (!account) return unsubscribedAt;
    this.#db
      .insert(mailUnsubscribes)
      .values({ account: accountKey(account), key, unsubscribedAt })
      .onConflictDoNothing()
      .run();
    return this.at(key) ?? unsubscribedAt;
  }
}
