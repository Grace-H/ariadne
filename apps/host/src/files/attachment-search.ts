import {
  FILE_NODE,
  fileIdFromUrl,
  MATCH_START,
  MATCH_END,
  MAX_FILE_NAME_CHARS,
  MAX_PDF_BYTES,
  PAGE_CONTENT_FIELD,
  type RpcParams,
  type RpcResult,
} from '@ariadne/contracts';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import * as Y from 'yjs';
import type { WorkspaceDb } from '../db/index.ts';
import { matchQuery } from '../search.ts';
import { scopeTerms } from '../search-scope.ts';
import { searchPdfText } from './search-pdf.ts';
import type { FileStore } from './store.ts';

type Source = 'page' | 'task';
type Hit = RpcResult<'search.attachments'>[number];

/** Read live blocks only. Deleted Yjs nodes can still contain a file URL. */
function blocks(state: Buffer): Map<string, string> {
  const found = new Map<string, string>();
  if (!state.includes('ariadne-file:')) return found;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    for (const node of doc
      .getXmlFragment(PAGE_CONTENT_FIELD)
      .createTreeWalker(() => true)) {
      if (!(node instanceof Y.XmlElement) || node.nodeName !== FILE_NODE)
        continue;
      const src: unknown = node.getAttribute('src');
      const name: unknown = node.getAttribute('name');
      const id = typeof src === 'string' && fileIdFromUrl(src);
      if (id)
        found.set(
          id,
          typeof name === 'string' && name.trim()
            ? name.slice(0, MAX_FILE_NAME_CHARS)
            : 'Attachment.pdf',
        );
    }
  } catch {
    // A damaged document can't tell us which files it still uses.
    found.clear();
  } finally {
    doc.destroy();
  }
  return found;
}

/** The file the extracted text is kept in, beside the workspace file. */
const PDF_INDEX_FILE = 'pdf-index.sqlite';
/** Bump to drop and read every PDF again after a change to the tables. */
const INDEX_VERSION = 1;

/** File IDs have no name or owner of their own. Keep the references
 * (names only, cheap to rebuild) in temporary tables so a move, rename or
 * trash never needs another PDF read. The extracted text lives in its own
 * file in the data folder, not in the workspace file or SQLite's temporary
 * store, so it stays out of backups and the File archive's reference scan,
 * is never written to the system temp folder, and survives a restart: a
 * start only reads PDFs added since. */
export class AttachmentSearch {
  readonly #db: WorkspaceDb['$client'];
  readonly #files: FileStore;
  readonly #stop = new AbortController();
  #turn: NodeJS.Immediate | undefined;
  #reading = false;

  /** `folder` is the data folder; the text is kept in memory without one. */
  constructor(db: WorkspaceDb, files: FileStore, folder?: string) {
    this.#db = db.$client;
    this.#files = files;
    this.#attach(folder ? join(folder, PDF_INDEX_FILE) : ':memory:');
    // Wake once per burst of writes, without polling while the host is idle.
    this.#db.function('schedule_pdf_index', () => {
      this.#schedule();
      return null;
    });
    this.#db.exec(`
      CREATE TEMP TABLE pending_pdf(id TEXT PRIMARY KEY);
      CREATE TEMP TABLE pending_doc(kind TEXT, owner TEXT, PRIMARY KEY(kind,owner));
      CREATE TEMP TABLE pdf_refs(kind TEXT, owner TEXT, id TEXT, name TEXT, PRIMARY KEY(kind,owner,id));
      CREATE INDEX temp.by_pdf ON pdf_refs(id);
      CREATE TEMP TRIGGER new_pdf AFTER INSERT ON files WHEN new.type='application/pdf' BEGIN
        INSERT INTO pending_pdf VALUES(new.id);
        SELECT schedule_pdf_index();
      END;
      CREATE TEMP TRIGGER removed_pdf AFTER DELETE ON files WHEN old.type='application/pdf' BEGIN
        DELETE FROM pdf_words WHERE id=old.id;
        DELETE FROM pdf_seen WHERE id=old.id;
        DELETE FROM pending_pdf WHERE id=old.id;
      END;
      DELETE FROM pdf_words WHERE id NOT IN (SELECT id FROM main.files WHERE type='application/pdf');
      DELETE FROM pdf_seen WHERE id NOT IN (SELECT id FROM main.files WHERE type='application/pdf');
      INSERT INTO pending_pdf SELECT id FROM main.files WHERE type='application/pdf' AND id NOT IN (SELECT id FROM pdf_seen);
    `);
    for (const kind of ['page', 'task']) {
      const owner = kind + '_id';
      this.#db.exec(`
        INSERT INTO pending_doc SELECT '${kind}', ${owner} FROM ${kind}_docs;
        CREATE TEMP TRIGGER removed_${kind}_refs AFTER DELETE ON ${kind}_docs BEGIN
          DELETE FROM pdf_refs WHERE kind='${kind}' AND owner=old.${owner};
        END;
      `);
      for (const change of ['INSERT', 'UPDATE'])
        this.#db.exec(`
        CREATE TEMP TRIGGER ${change}_${kind}_refs AFTER ${change} ON ${kind}_docs BEGIN
          DELETE FROM pdf_refs WHERE kind='${kind}' AND owner=new.${owner};
          INSERT INTO pending_doc VALUES('${kind}',new.${owner}) ON CONFLICT DO NOTHING;
          SELECT schedule_pdf_index();
        END;
      `);
    }
    this.#schedule();
  }

  /** Opens the text index as `pdfidx`; a damaged or older one starts over. */
  #attach(path: string): void {
    const open = () => {
      this.#db.exec(
        `ATTACH DATABASE '${path.replaceAll("'", "''")}' AS pdfidx`,
      );
      this.#db.pragma('pdfidx.secure_delete = ON');
      if (path !== ':memory:') {
        this.#db.pragma('pdfidx.journal_mode = WAL');
        this.#db.pragma('pdfidx.synchronous = OFF');
      }
      const version = this.#db.pragma('pdfidx.user_version', {
        simple: true,
      });
      if (version !== INDEX_VERSION)
        this.#db.exec(`
          DROP TABLE IF EXISTS pdfidx.pdf_words;
          DROP TABLE IF EXISTS pdfidx.pdf_seen;
        `);
      this.#db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS pdfidx.pdf_words USING fts5(id UNINDEXED, body);
        CREATE TABLE IF NOT EXISTS pdfidx.pdf_seen(id TEXT PRIMARY KEY);
        PRAGMA pdfidx.user_version = ${INDEX_VERSION};
      `);
    };
    try {
      open();
    } catch (error) {
      // A cache: delete what can't be read and read the PDFs again.
      console.warn('[pdf-search] Starting the index again', error);
      try {
        this.#db.exec('DETACH DATABASE pdfidx');
      } catch {
        // It was never attached.
      }
      for (const end of ['', '-wal', '-shm'])
        rmSync(path + end, { force: true });
      open();
    }
  }

  // Refresh edited documents on the next turn even while a large PDF
  // is being read. At most one reader and one batch can be pending.
  #schedule(): void {
    if (this.#turn || this.#stop.signal.aborted) return;
    this.#turn = setImmediate(() => {
      this.#turn = undefined;
      try {
        if (this.#documents()) this.#schedule();
        if (!this.#reading)
          void this.#nextPdf().catch((error: unknown) =>
            console.warn('[pdf-search]', error),
          );
      } catch (error) {
        console.warn('[pdf-search]', error);
      }
    }).unref();
  }

  #documents(): boolean {
    const pending = this.#db
      .prepare<[], { kind: Source; owner: string }>(
        'SELECT kind,owner FROM pending_doc LIMIT 32',
      )
      .all();
    if (!pending.length) return false;
    const insert = this.#db.prepare('INSERT INTO pdf_refs VALUES(?,?,?,?)');
    const done = this.#db.prepare(
      'DELETE FROM pending_doc WHERE kind=? AND owner=?',
    );
    for (const { kind, owner } of pending) {
      const row = this.#db
        .prepare<[string], { state: Buffer }>(
          `SELECT state FROM ${kind}_docs WHERE ${kind}_id=?`,
        )
        .get(owner);
      if (row)
        for (const [id, name] of blocks(row.state))
          insert.run(kind, owner, id, name);
      done.run(kind, owner);
    }
    return true;
  }

  async #nextPdf(): Promise<void> {
    const row = this.#db
      .prepare<[], { id: string }>('SELECT id FROM pending_pdf LIMIT 1')
      .get();
    if (!row) return;
    const { id } = row;
    this.#db.prepare('DELETE FROM pending_pdf WHERE id=?').run(id);
    this.#reading = true;
    try {
      const bytes = this.#files.read(id, 0, MAX_PDF_BYTES).data;
      const text = await searchPdfText(bytes, this.#stop.signal);
      if (this.#stop.signal.aborted || !this.#files.info(id)) return;
      // Seen even when there is no text (scanned, broken, protected), so
      // the next start does not read it again.
      this.#db.transaction(() => {
        this.#db.prepare('INSERT OR IGNORE INTO pdf_seen VALUES(?)').run(id);
        if (text)
          this.#db.prepare('INSERT INTO pdf_words VALUES(?,?)').run(id, text);
      })();
    } catch (error) {
      // Left unseen: the next start tries this file once more.
      console.warn('[pdf-search] Could not index file', id, error);
    } finally {
      this.#reading = false;
      this.#schedule();
    }
  }

  search({ query, projectId, limit }: RpcParams<'search.attachments'>): Hit[] {
    const match = matchQuery(query);
    if (!match) return [];
    const scope = scopeTerms(
      { projectId },
      { project: 'project_id', changed: 'updated_at' },
    );
    return this.#db
      .prepare<unknown[], Hit>(
        `
      WITH owners AS (
        SELECT r.id,r.name,p.project_id FROM pdf_refs r JOIN live_pages p ON p.id=r.owner WHERE r.kind='page'
        UNION ALL SELECT r.id,r.name,t.project_id FROM pdf_refs r JOIN tasks t ON t.id=r.owner WHERE r.kind='task'
        UNION ALL SELECT a.ref_id,a.name,c.project_id FROM conversation_attachments a
          JOIN conversation_messages m ON a.message_id=m.id JOIN conversations c ON m.conversation_id=c.id
          WHERE a.kind='file' AND a.type='pdf' AND m.hidden=0
      )
      SELECT id, (SELECT name FROM owners WHERE owners.id=pdf_words.id ${scope.sql} LIMIT 1) AS name,
        snippet(pdf_words,1,?,?,'…',16) AS snippet
      FROM pdf_words WHERE pdf_words MATCH ? AND name IS NOT NULL ORDER BY rank LIMIT ?
    `,
      )
      .all(...scope.args, MATCH_START, MATCH_END, match, limit);
  }

  close(): void {
    if (this.#turn) clearImmediate(this.#turn);
    this.#stop.abort();
  }
}
