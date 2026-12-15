import type { MailAccount, MailReplyHead } from '@ariadne/contracts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { MailDrafts } from './drafts.ts';
import { MailFolderStore } from './folder-store.ts';
import { MailStore, type NewMessage } from './store.ts';

const ACCOUNT: MailAccount = {
  host: 'IMAP.example.com',
  port: 993,
  user: 'me@example.com',
  smtp: null,
  signIn: 'password',
};

const HEAD: MailReplyHead = {
  kind: 'replyAll',
  to: 'ann@example.com',
  cc: 'bo@example.com',
  bcc: 'me@example.com',
};

let dir: string;
let path: string;
let database: OpenedDatabase;
let store: MailStore;

const message = (uid: number, id = `<m${uid}@example.com>`): NewMessage => ({
  uid,
  from: { name: 'Ann', address: 'ann@example.com' },
  subject: `Message ${uid}`,
  date: new Date(Date.UTC(2026, 11, 1) + uid * 60_000).toISOString(),
  seen: true,
  messageId: id,
});

const sync = (
  uidValidity: string,
  { remove = [], add = [] }: { remove?: number[]; add?: NewMessage[] },
) =>
  store.applySync({
    uidValidity,
    remove,
    add,
    seen: new Map(),
    syncedAt: '2026-12-15T10:00:00.000Z',
  });

const byMessageId = (messageId: string) =>
  store
    .messages()
    .map((summary) => store.find(summary.id))
    .find((row) => row?.messageId === messageId);

const drafts = () =>
  new MailDrafts({ db: database.db, changed: () => undefined }).list();

function open(): void {
  database = openDatabase(path);
  store = new MailStore(database.db);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mail-kept-replies-'));
  path = join(dir, 'workspace.db');
  open();
  store.replaceAccount(ACCOUNT);
  sync('1', { add: [message(1), message(2)] });
});

afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('reply drafts through mailbox resynchronization (#1397)', () => {
  it('puts a draft back on its message after the server renumbers the inbox', () => {
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'Yes, noon.', HEAD);
    sync('2', { add: [message(11, '<m1@example.com>'), message(12)] });
    expect(byMessageId('<m1@example.com>')).toMatchObject({
      uid: 11,
      draft: 'Yes, noon.',
      draftHead: HEAD,
    });
    expect(drafts()).toEqual([]);
  });

  it('keeps a draft as new mail when its message falls out of the newest kept, through a relaunch', () => {
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'Yes, noon.', HEAD);
    sync('1', { remove: [1], add: [message(3)] });
    expect(byMessageId('<m1@example.com>')).toBeUndefined();
    database.close();
    open();
    expect(drafts()).toEqual([
      expect.objectContaining({
        to: 'ann@example.com',
        cc: 'bo@example.com',
        bcc: 'me@example.com',
        subject: 'Re: Message 1',
        text: 'Yes, noon.',
        writtenBy: null,
      }),
    ]);
  });

  it('keeps a forward and a plain reply as new mail with their people and kind', () => {
    const forward = {
      kind: 'forward' as const,
      to: 'cy@example.com',
      cc: '',
      bcc: '',
    };
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'FYI', {
      ...forward,
      writtenBy: 'Assistant',
    });
    store.setDraft(byMessageId('<m2@example.com>')!.id, 'Thanks!');
    sync('1', { remove: [1, 2], add: [message(3)] });
    expect(
      drafts()
        .map(({ to, subject, text, writtenBy }) => ({
          to,
          subject,
          text,
          writtenBy,
        }))
        .sort((a, b) => a.text.localeCompare(b.text)),
    ).toEqual([
      {
        to: 'cy@example.com',
        subject: 'Fwd: Message 1',
        text: 'FYI',
        writtenBy: 'Assistant',
      },
      {
        to: 'ann@example.com',
        subject: 'Re: Message 2',
        text: 'Thanks!',
        writtenBy: null,
      },
    ]);
  });

  it('puts drafts back after signing out and in again to the same account, and keeps the rest as new mail', () => {
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'Yes, noon.', HEAD);
    store.setDraft(byMessageId('<m2@example.com>')!.id, 'Gone soon.');
    store.clear();
    database.close();
    open();
    // The same mailbox, its host written in another case.
    store.replaceAccount({ ...ACCOUNT, host: 'imap.example.com' });
    sync('1', { add: [message(1)] });
    expect(byMessageId('<m1@example.com>')).toMatchObject({
      draft: 'Yes, noon.',
      draftHead: HEAD,
    });
    // Its message is no longer on the server: it is new mail now.
    expect(drafts()).toEqual([
      expect.objectContaining({ subject: 'Re: Message 2', text: 'Gone soon.' }),
    ]);
  });

  it('keeps the drafts of another account as new mail rather than out of reach', () => {
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'Yes, noon.', HEAD);
    store.replaceAccount({ ...ACCOUNT, user: 'other@example.com' });
    // The other mailbox has a message with the same Message-ID: not ours.
    sync('1', { add: [message(1)] });
    expect(byMessageId('<m1@example.com>')?.draft).toBeNull();
    expect(drafts()).toEqual([
      expect.objectContaining({ to: 'ann@example.com', text: 'Yes, noon.' }),
    ]);
  });

  it('keeps as new mail a draft of a message without Message-ID, or kept with no account', () => {
    sync('1', { add: [message(3, '')] });
    const noId = store.messages().find((m) => m.subject === 'Message 3');
    store.setDraft(noId!.id, 'No id');
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'No account');
    database.db.$client.prepare('DELETE FROM mail_accounts').run();
    database.db.$client
      .prepare(
        "DELETE FROM mail_messages WHERE message_id = '<m1@example.com>'",
      )
      .run();
    store.replaceAccount(ACCOUNT);
    sync('1', { add: [message(1), message(3, '')] });
    expect(byMessageId('<m1@example.com>')?.draft).toBeNull();
    expect(
      drafts()
        .map((draft) => draft.text)
        .sort(),
    ).toEqual(['No account', 'No id']);
  });

  it('puts a draft on the inbox copy of a message kept in the inbox and Sent', () => {
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'To myself');
    store.applySentSync({
      folder: 'Sent',
      uidValidity: '3',
      remove: [],
      add: [message(1)],
    });
    sync('2', { add: [message(21, '<m1@example.com>'), message(22)] });
    const copies = database.db.$client
      .prepare(
        "SELECT folder, draft FROM mail_messages WHERE message_id = '<m1@example.com>' ORDER BY folder",
      )
      .all();
    expect(copies).toEqual([
      { folder: 'inbox', draft: 'To myself' },
      { folder: 'sent', draft: null },
    ]);
    expect(drafts()).toEqual([]);
  });

  it('keeps the draft of a browsed folder renumbered or cut, and of a message moved out', () => {
    const folders = new MailFolderStore(database.db);
    folders.replace([
      {
        path: 'Archive',
        name: 'Archive',
        role: 'archive',
        depth: 0,
        selectable: true,
        total: 2,
        unseen: 0,
      },
    ]);
    const archive = folders.byPath('Archive')!;
    const folderSync = (
      uidValidity: string,
      add: NewMessage[],
      remove: number[] = [],
    ) =>
      folders.applySync({
        id: archive.id,
        uidValidity,
        total: 2,
        remove,
        add,
        seen: new Map(),
      });
    folderSync('7', [
      message(5, '<a5@example.com>'),
      message(6, '<a6@example.com>'),
    ]);
    store.setDraft(byMessageId('<a5@example.com>')!.id, 'Renumbered', HEAD);
    store.setDraft(byMessageId('<a6@example.com>')!.id, 'Cut');
    folderSync('8', [message(15, '<a5@example.com>')]);
    expect(byMessageId('<a5@example.com>')).toMatchObject({
      uid: 15,
      draft: 'Renumbered',
    });
    expect(drafts().map((draft) => draft.text)).toEqual(['Cut']);

    // A message taken for a move that fails comes back with its one draft.
    store.setDraft(byMessageId('<m1@example.com>')!.id, 'Mine');
    const taken = store.take(byMessageId('<m1@example.com>')!.id);
    store.putBack(taken!, 1);
    sync('1', {});
    expect(byMessageId('<m1@example.com>')?.draft).toBe('Mine');
    expect(drafts().map((draft) => draft.text)).toEqual(['Cut']);
  });
});
