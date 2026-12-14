/**
 * Reads and writes the rows behind search by meaning for `SemanticIndex`:
 * the items' text and documents, and the stored passages and vectors.
 */
import type Database from 'better-sqlite3';
import { stateText } from './search.ts';

type Sqlite = Database.Database;
export type Kind = 'page' | 'task';

const EMPTY = Buffer.alloc(0);

/** Clears the item's stale mark: its stored text was read just now. */
export function markRead(sqlite: Sqlite, kind: Kind, id: string): void {
  sqlite
    .prepare(
      'UPDATE semantic_items SET stale = 0 WHERE kind = ? AND item_id = ?',
    )
    .run(kind, id);
}

/** The item's stored document, empty when it has none. */
function storedState(sqlite: Sqlite, kind: Kind, id: string): Buffer {
  const row = sqlite
    .prepare(
      kind === 'page'
        ? 'SELECT state FROM page_docs WHERE page_id = ?'
        : 'SELECT state FROM task_docs WHERE task_id = ?',
    )
    .get(id) as { state: Buffer } | undefined;
  return row?.state ?? EMPTY;
}

/** The stored vectors of an item's passages, by passage text. */
export function storedVectors(
  sqlite: Sqlite,
  kind: Kind,
  id: string,
): Map<string, Float32Array> {
  const rows = sqlite
    .prepare(
      `SELECT c.text, v.embedding FROM semantic_chunks c
       JOIN semantic_vectors v ON v.rowid = c.id
       WHERE c.kind = ? AND c.item_id = ?`,
    )
    .all(kind, id) as { text: string; embedding: Buffer }[];
  return new Map(
    rows.map((row) => [
      row.text,
      // A copy: the buffer belongs to SQLite's row.
      new Float32Array(
        row.embedding.buffer.slice(
          row.embedding.byteOffset,
          row.embedding.byteOffset + row.embedding.byteLength,
        ),
      ),
    ]),
  );
}

/** Whether the page (out of the trash) or task is still there. */
export function itemExists(sqlite: Sqlite, kind: Kind, id: string): boolean {
  const table = kind === 'page' ? 'live_pages' : 'tasks';
  return !!sqlite.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);
}

/** Removes an item's passages and vectors. Call inside a transaction. */
export function removeItem(sqlite: Sqlite, kind: Kind, id: string): void {
  const ids = sqlite
    .prepare('SELECT id FROM semantic_chunks WHERE kind = ? AND item_id = ?')
    .pluck()
    .all(kind, id) as number[];
  // One by rowid: vec0 cannot look up a rowid list from a subquery.
  const removeVector = sqlite.prepare(
    'DELETE FROM semantic_vectors WHERE rowid = ?',
  );
  for (const chunk of ids) removeVector.run(BigInt(chunk));
  sqlite
    .prepare('DELETE FROM semantic_chunks WHERE kind = ? AND item_id = ?')
    .run(kind, id);
  sqlite
    .prepare('DELETE FROM semantic_items WHERE kind = ? AND item_id = ?')
    .run(kind, id);
}

/** Bound both the number of Yjs documents decoded and the text they add. */
function taskDiscussion(sqlite: Sqlite, id: string): string {
  const comments = sqlite.prepare<[string], { state: Buffer }>(
    `SELECT state FROM task_comments WHERE task_id = ? AND state IS NOT NULL
     ORDER BY entry_id DESC LIMIT 100`,
  );
  let text = '';
  for (const row of comments.iterate(id)) {
    const words = stateText(row.state);
    if (words) text += (text ? '\n' : '') + words;
    if (text.length >= 32_000) return text.slice(0, 32_000);
  }
  return text;
}

/** The item's title, plain text and document, or undefined when gone. */
export function readItem(
  sqlite: Sqlite,
  kind: Kind,
  id: string,
):
  | { title: string; text: string; discussion: string; changed: () => boolean }
  | undefined {
  const row = sqlite
    .prepare(
      kind === 'page'
        ? `SELECT p.title, d.state FROM live_pages p
           LEFT JOIN page_docs d ON d.page_id = p.id WHERE p.id = ?`
        : `SELECT t.title, d.state FROM tasks t
           LEFT JOIN task_docs d ON d.task_id = t.id WHERE t.id = ?`,
    )
    .get(id) as { title: string; state: Buffer | null } | undefined;
  if (!row) return undefined;
  const state = row.state ?? EMPTY;
  const discussion = kind === 'task' ? taskDiscussion(sqlite, id) : '';
  return {
    title: row.title,
    text: row.state ? stateText(row.state) : '',
    discussion,
    changed: () =>
      // Read from the table again, not counted from this connection's writes,
      // so a write through any connection is seen.
      !state.equals(storedState(sqlite, kind, id)) ||
      (kind === 'task' && discussion !== taskDiscussion(sqlite, id)),
  };
}
