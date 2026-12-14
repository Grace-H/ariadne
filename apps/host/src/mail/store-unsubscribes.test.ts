import { expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { MailStore } from './store.ts';
import { UnsubscribedLists } from './unsubscribed.ts';
import { listKey, unsubscribeOf } from './unsubscribe-header.ts';

const account = (user: string) => ({
  host: 'imap.example',
  port: 993,
  user,
  smtp: null,
  signIn: 'password' as const,
});

function store() {
  const database = openDatabase(':memory:');
  const accounts = new MailStore(database.db);
  const lists = new UnsubscribedLists(database.db, () => accounts.account());
  // The store and its lists, in the shape the tests below read.
  return {
    database,
    store: Object.assign(accounts, {
      unsubscribedAt: (key: string) => lists.at(key),
      rememberUnsubscribe: (key: string, at: string) => lists.remember(key, at),
    }),
  };
}

it('keeps unsubscribes when the same mailbox signs in again, and drops them for another or on disconnect', () => {
  const { database, store: mail } = store();
  try {
    mail.replaceAccount(account('me@example.com'));
    mail.rememberUnsubscribe(
      'list:news@news.example',
      '2026-12-01T10:00:00.000Z',
    );
    mail.replaceAccount(account('me@example.com'));
    expect(mail.unsubscribedAt('list:news@news.example')).toBe(
      '2026-12-01T10:00:00.000Z',
    );
    mail.replaceAccount(account('other@example.com'));
    expect(mail.unsubscribedAt('list:news@news.example')).toBeUndefined();
    mail.replaceAccount(account('me@example.com'));
    expect(mail.unsubscribedAt('list:news@news.example')).toBeUndefined();
    mail.rememberUnsubscribe('from:a@b.example', '2026-12-02T10:00:00.000Z');
    mail.clear();
    mail.replaceAccount(account('me@example.com'));
    expect(mail.unsubscribedAt('from:a@b.example')).toBeUndefined();
  } finally {
    database.close();
  }
});

it('keeps the first date when the same list is saved twice', () => {
  const { database, store: mail } = store();
  try {
    mail.replaceAccount(account('me@example.com'));
    expect(
      mail.rememberUnsubscribe('from:a@b.example', '2026-12-01T10:00:00.000Z'),
    ).toBe('2026-12-01T10:00:00.000Z');
    expect(
      mail.rememberUnsubscribe('from:a@b.example', '2026-12-05T10:00:00.000Z'),
    ).toBe('2026-12-01T10:00:00.000Z');
  } finally {
    database.close();
  }
});

it('binds a List-Id to the sender domain, so another domain cannot borrow it', () => {
  const row = (address: string) => ({ id: 7, from: { address } });
  expect(listKey('news', row('Hello@News.Example'))).toBe(
    'list:news@news.example',
  );
  expect(listKey('news', row('x@evil.example'))).not.toBe(
    listKey('news', row('x@news.example')),
  );
  expect(listKey(undefined, row('A@B.example'))).toBe('from:a@b.example');
  expect(listKey('news', row('not an address'))).toBe('message:7');
});

it('reads a List-Id in upper case and with dots, and ignores one it cannot read', () => {
  const header = (listId: string) =>
    unsubscribeOf(
      [
        'List-Id: Weekly <' + listId + '>',
        'List-Unsubscribe: <https://news.example/u>',
      ].map((line) => ({
        key: line.slice(0, line.indexOf(':')).toLowerCase(),
        line,
      })),
    );
  expect(header('News.List-1.Example.COM')?.listId).toBe(
    'news.list-1.example.com',
  );
  expect(header('with space')?.listId).toBeUndefined();
});
