import { MATCH_END, MATCH_START } from '@ariadne/contracts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { migrationsBefore } from '../test-migrations.ts';
import { ConversationSearch, readable } from './search.ts';

import {
  conversation,
  database,
  message,
  search,
  useConversationSearch,
} from './search-test-setup.ts';

useConversationSearch();

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const ids = (query: string, span: object = {}) =>
  search.search({ query, limit: 10, ...span }).map((hit) => hit.id);

describe('ConversationSearch', () => {
  it('names the project for title, message and latest hits', () => {
    conversation(A, 'Cave', '2026-12-01T10:00:00.000Z');
    message(A, 'Bring rope');
    const sql = database.db.$client;
    sql
      .prepare(
        "INSERT INTO projects (id, name, position, created_at, updated_at) VALUES (?, 'Game', 0, datetime('now'), datetime('now'))",
      )
      .run(B);
    sql
      .prepare('UPDATE conversations SET project_id = ? WHERE id = ?')
      .run(B, A);
    for (const query of ['Cave', 'rope', ''])
      expect(search.search({ query, limit: 1 })[0]?.place).toBe('Game');
  });

  it('finds a conversation by words across its messages, title matches first', () => {
    conversation(A, 'Cave level ideas', '2026-12-01T10:00:00.000Z');
    conversation(B, 'Shopping', '2026-12-05T10:00:00.000Z');
    message(A, 'How deep should the cave go?');
    message(B, 'We need rope for the cave trip.');
    message(B, 'And a lamp, of course.');
    expect(ids('cave')).toEqual([A, B]);
    // Words from two messages of one conversation count together.
    expect(ids('rope lamp')).toEqual([B]);
    expect(ids('CAVE déep')).toEqual([A]);
    const [hit] = search.search({ query: 'lamp', limit: 5 });
    expect(hit).toMatchObject({ id: B, title: 'Shopping' });
    expect(hit?.snippet).toContain(`${MATCH_START}lamp${MATCH_END}`);
  });

  it('reads "a phrase", -word and in:title', () => {
    conversation(A, 'Cave plan', '2026-12-01T10:00:00.000Z');
    conversation(B, 'Shopping', '2026-12-05T10:00:00.000Z');
    message(A, 'The lantern festival is near.');
    message(B, 'A festival of lantern light, and a boss.');
    expect(ids('lantern festival').sort()).toEqual([A, B]);
    expect(ids('"lantern festival"')).toEqual([A]);
    expect(ids('festival -boss')).toEqual([A]);
    expect(ids('"lantern festival" -boss')).toEqual([A]);
    // in:title reads titles alone, and -word then reads titles alone too.
    expect(ids('cave in:title')).toEqual([A]);
    expect(ids('lantern in:title')).toEqual([]);
    expect(ids('plan -shopping in:title')).toEqual([A]);
    expect(ids('in:title')).toHaveLength(2);
    expect(ids('-boss')).toEqual([]);
  });

  it('names the message that matched best, leaving out hidden answers', () => {
    conversation(A, 'Rope', '2026-12-01T10:00:00.000Z');
    message(A, 'Which knot?');
    const bowline = message(A, 'A bowline knot holds a loop.');
    message(A, 'A clove hitch, if it is a knot for a pole.', { hidden: true });
    const [hit] = search.search({ query: 'bowline knot', limit: 5 });
    expect(hit?.messageId).toBe(bowline);
    expect(hit?.snippet).toContain(`${MATCH_START}bowline${MATCH_END}`);
    // Words only a hidden answer holds find nothing.
    expect(ids('clove')).toEqual([]);
    // A title match alone has no message to open at.
    expect(search.search({ query: 'rope', limit: 5 })[0]).toMatchObject({
      id: A,
      snippet: '',
      messageId: null,
    });
    expect(search.search({ query: '', limit: 5 })[0]?.messageId).toBeNull();
  });

  it('forgets a deleted message and follows a changed one', () => {
    conversation(A, 'Rope', '2026-12-01T10:00:00.000Z');
    const id = message(A, 'A bowline knot holds a loop.');
    // Nothing edits a message in place yet; if anything does, search follows.
    database.db.$client
      .prepare('UPDATE conversation_messages SET text = ? WHERE id = ?')
      .run('A clove hitch grips a post.', id);
    expect(ids('bowline')).toEqual([]);
    expect(ids('clove')).toEqual([A]);
    database.db.$client
      .prepare('UPDATE conversation_messages SET text = ? WHERE id = ?')
      .run('A bowline knot holds a loop.', id);
    database.db.$client
      .prepare('DELETE FROM conversation_messages WHERE id = ?')
      .run(id);
    expect(ids('bowline')).toEqual([]);
  });

  it('keeps to a span and lists the latest without words', () => {
    conversation(A, 'Early plan', '2026-12-01T10:00:00.000Z');
    conversation(B, 'Late plan', '2026-12-05T10:00:00.000Z');
    expect(ids('plan', { after: '2026-12-03T00:00:00Z' })).toEqual([B]);
    expect(ids('plan', { before: '2026-12-03T00:00:00Z' })).toEqual([A]);
    expect(ids('')).toEqual([B, A]);
    expect(ids('', { before: '2026-12-01T10:00:00.000Z' })).toEqual([]);
    expect(ids('"*')).toEqual([]);
  });

  it('follows renames and forgets deleted conversations', () => {
    conversation(A, 'Untitled', '2026-12-01T10:00:00.000Z');
    message(A, 'Something about looms');
    database.db.$client
      .prepare('UPDATE conversations SET title = ? WHERE id = ?')
      .run('Weaving', A);
    expect(ids('weaving')).toEqual([A]);
    database.db.$client
      .prepare('DELETE FROM conversations WHERE id = ?')
      .run(A);
    expect(ids('looms')).toEqual([]);
  });
});

describe('the message index migration (0095)', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('indexes the messages and titles an older build kept', () => {
    dir = mkdtempSync(join(tmpdir(), 'ariadne-conversation-search-'));
    const file = join(dir, 'workspace.db');
    const old = openDatabase(file, {
      migrationsFolder: migrationsBefore(
        dir,
        '0095_conversation_message_search',
      ),
    });
    old.db.$client
      .prepare(
        `INSERT INTO conversations (id, title, created_at, updated_at)
         VALUES (?, 'Weaving', '2026-12-01T10:00:00.000Z', '2026-12-01T10:00:00.000Z')`,
      )
      .run(A);
    const looms = Number(
      old.db.$client
        .prepare(
          `INSERT INTO conversation_messages (conversation_id, role, text, at)
           VALUES (?, 'user', 'Something about looms', '2026-12-01T00:00:00.000Z')`,
        )
        .run(A).lastInsertRowid,
    );
    old.close();

    const migrated = openDatabase(file);
    try {
      const found = new ConversationSearch(migrated.db);
      expect(found.search({ query: 'looms', limit: 5 })).toMatchObject([
        { id: A, messageId: looms },
      ]);
      expect(found.search({ query: 'weaving', limit: 5 })).toMatchObject([
        { id: A, messageId: null },
      ]);
    } finally {
      migrated.close();
    }
  });
});

describe('readable', () => {
  it('reads a snippet of Markdown as words on one line', () => {
    expect(
      readable(
        `- A **${MATCH_START}bowline${MATCH_END}** with \`code\` and [a link](ariadne:page/x)\n## Next *step* …`,
      ),
    ).toBe(
      `A ${MATCH_START}bowline${MATCH_END} with code and a link Next step …`,
    );
  });
});
