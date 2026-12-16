import { afterEach, beforeEach } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { ConversationSearch } from './search.ts';

export let database: OpenedDatabase;
export let search: ConversationSearch;

/**
 * Opens a fresh workspace before each test of the file that calls it.
 * Tests share workers (`isolate: false`), so this module loads once per
 * worker: hooks at its top level would run only for the first file that
 * imports it.
 */
export function useConversationSearch(): void {
  beforeEach(() => {
    database = openDatabase(':memory:');
    search = new ConversationSearch(database.db);
  });
  afterEach(() => database.close());
}

/** A conversation as the store keeps one, last active at `at`. */
export function conversation(id: string, title: string, at: string): void {
  database.db.$client
    .prepare(
      `INSERT INTO conversations (id, title, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
    )
    .run(id, title, at, at);
}

/** Adds a message to conversation `id`; answers with the message's id. */
export function message(
  id: string,
  text: string,
  { hidden = false } = {},
): number {
  return Number(
    database.db.$client
      .prepare(
        `INSERT INTO conversation_messages (conversation_id, role, text, hidden, at)
         VALUES (?, 'user', ?, ?, '2026-12-01T00:00:00.000Z')`,
      )
      .run(id, text, hidden ? 1 : 0).lastInsertRowid,
  );
}
