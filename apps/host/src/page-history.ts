import {
  PAGE_CONTENT_FIELD,
  type PageVersion,
  type PageVersionAuthor,
  type RowValues,
} from '@ariadne/contracts';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import * as Y from 'yjs';
import { sameRowValues } from './databases/row-versions.ts';
import type { WorkspaceDb } from './db/index.ts';
import { pageVersions } from './db/schema.ts';
import { sliced } from './page-rows.ts';

/** How long editing must pause before the host saves a version. */
export const VERSION_PAUSE_MS = 60_000;

/** Versions kept per page; older ones are removed. */
export const MAX_VERSIONS = 100;

type Tx = Pick<WorkspaceDb, 'select' | 'insert' | 'delete'>;
type Reader = Pick<WorkspaceDb, 'select'>;
type VersionRow = typeof pageVersions.$inferSelect;

function toVersion(
  row: Pick<VersionRow, 'id' | 'createdAt' | 'author' | 'restoredFrom'>,
): PageVersion {
  return {
    id: row.id,
    createdAt: row.createdAt,
    author: row.author,
    restoredFrom: row.restoredFrom,
  };
}

/** A page's document to save as a version, and by whom. */
export interface VersionToSave {
  pageId: string;
  doc: Y.Doc;
  author: PageVersionAuthor;
  restoredFrom?: string | null;
}

/** Changes made since the last version, and by whom. */
interface Pending {
  author: PageVersionAuthor;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Keeps each page's versions. A version is saved once editing pauses, and
 * before a change by someone else (the AI, an agent) lands on unsaved work,
 * so every AI or agent change can be taken back. A database row's version
 * keeps its property values beside its document (#935), and a change to
 * them counts as an edit of the page.
 */
export class PageHistory {
  #db: WorkspaceDb;
  #pauseMs: number;
  #pending = new Map<string, Pending>();
  /** Called with the page id after a version is saved. */
  #saved: (id: string) => void;
  /** Reads pages' stored states; a page that is gone has none. */
  #load: (ids: readonly string[]) => Map<string, Uint8Array>;
  /** Row pages' values to keep, or null for a page that is no row. */
  #rowValues: (
    tx: Reader,
    ids: readonly string[],
  ) => Map<string, RowValues | null>;

  constructor(
    db: WorkspaceDb,
    {
      pauseMs = VERSION_PAUSE_MS,
      load,
      saved,
      rowValues,
    }: {
      pauseMs?: number;
      load: (ids: readonly string[]) => Map<string, Uint8Array>;
      saved: (id: string) => void;
      rowValues: (
        tx: Reader,
        ids: readonly string[],
      ) => Map<string, RowValues | null>;
    },
  ) {
    this.#db = db;
    this.#pauseMs = pauseMs;
    this.#load = load;
    this.#saved = saved;
    this.#rowValues = rowValues;
  }

  /** Versions of a page, newest first. */
  list(pageId: string): PageVersion[] {
    return this.#db
      .select({
        id: pageVersions.id,
        createdAt: pageVersions.createdAt,
        author: pageVersions.author,
        restoredFrom: pageVersions.restoredFrom,
      })
      .from(pageVersions)
      .where(eq(pageVersions.pageId, pageId))
      .orderBy(desc(pageVersions.id))
      .all()
      .map(toVersion);
  }

  /** One version of a page, or undefined if the page has no such version. */
  get(pageId: string, versionId: number): VersionRow | undefined {
    return this.#db
      .select()
      .from(pageVersions)
      .where(
        and(eq(pageVersions.pageId, pageId), eq(pageVersions.id, versionId)),
      )
      .get();
  }

  /**
   * Call inside the transaction that changes a page, with its document as it
   * was before. When the changes not yet in a version were made by someone
   * else (or are left over from before a restart), they are saved first;
   * with `always`, whoever made them. Returns true when a version was saved.
   * What is pending stays until `after` or `forget`, so a transaction that
   * rolls back leaves it as it was.
   */
  before(
    tx: Tx,
    pageId: string,
    doc: Y.Doc,
    author: PageVersionAuthor,
    always = false,
  ): boolean {
    const pending = this.#pending.get(pageId);
    if (!always && pending?.author === author) return false;
    return this.save(tx, pageId, doc, pending?.author ?? 'user');
  }

  /**
   * `before`, for a change to a row's values: they leave its document as
   * it is, so this reads it. Call inside the change's transaction.
   */
  beforeValues(tx: Tx, pageId: string, author: PageVersionAuthor): boolean {
    // Nothing to save: no document to read (a bulk edit's rows, #998).
    if (this.#pending.get(pageId)?.author === author) return false;
    return (
      this.#withDoc(pageId, (doc) => this.before(tx, pageId, doc, author)) ??
      false
    );
  }

  /**
   * Call after a change is committed: a version of it is saved once no
   * further change comes for a while.
   */
  after(pageId: string, author: PageVersionAuthor): void {
    const pending = this.#pending.get(pageId);
    if (pending) clearTimeout(pending.timer);
    const timer = setTimeout(() => this.#settle([pageId]), this.#pauseMs);
    timer.unref();
    this.#pending.set(pageId, { author, timer });
  }

  /**
   * Saves `doc` as a version by `author`, unless it matches the latest one.
   * Returns true if saved.
   */
  save(
    tx: Tx,
    pageId: string,
    doc: Y.Doc,
    author: PageVersionAuthor,
    restoredFrom: string | null = null,
  ): boolean {
    return this.saveMany(tx, [{ pageId, doc, author, restoredFrom }]).has(
      pageId,
    );
  }

  /**
   * `save` for many pages at once, in a few statements: the host saves every
   * pending version when it stops, thousands after a big import (#1325).
   * Each page may appear once. Returns the ids of the pages a version was
   * saved for.
   */
  saveMany(tx: Tx, items: readonly VersionToSave[]): Set<string> {
    const saved = new Set<string>();
    for (const slice of sliced(items)) {
      const ids = slice.map((item) => item.pageId);
      const properties = this.#rowValues(tx, ids);
      const latest = this.#latest(tx, ids);
      const createdAt = new Date().toISOString();
      const rows: (typeof pageVersions.$inferInsert)[] = [];
      for (const { pageId, doc, author, restoredFrom = null } of slice) {
        const snapshot = Y.snapshot(doc);
        const values = properties.get(pageId) ?? null;
        const last = latest.get(pageId);
        if (
          restoredFrom === null &&
          (last
            ? Y.equalSnapshots(Y.decodeSnapshot(last.snapshot), snapshot) &&
              sameRowValues(last.properties, values)
            : isEmpty(doc) && isEmptyRow(values))
        ) {
          continue;
        }
        rows.push({
          pageId,
          createdAt,
          author,
          restoredFrom,
          state: Buffer.from(Y.encodeStateAsUpdate(doc)),
          snapshot: Buffer.from(Y.encodeSnapshot(snapshot)),
          properties: values,
        });
        saved.add(pageId);
      }
      if (rows.length > 0) tx.insert(pageVersions).values(rows).run();
      // A page with no version yet has none to remove.
      for (const row of rows) {
        if (latest.has(row.pageId)) this.#prune(tx, row.pageId);
      }
    }
    return saved;
  }

  /** The newest version of each of `ids`, by page. */
  #latest(
    tx: Reader,
    ids: readonly string[],
  ): Map<string, Pick<VersionRow, 'snapshot' | 'properties'>> {
    return new Map(
      tx
        .select({
          pageId: pageVersions.pageId,
          snapshot: pageVersions.snapshot,
          properties: pageVersions.properties,
        })
        .from(pageVersions)
        .where(
          and(
            inArray(pageVersions.pageId, [...ids]),
            eq(
              pageVersions.id,
              sql`(select max(newest.id) from page_versions newest where newest.page_id = ${pageVersions.pageId})`,
            ),
          ),
        )
        .all()
        .map((row) => [row.pageId, row]),
    );
  }

  /** Keeps the newest MAX_VERSIONS of a page. */
  #prune(tx: Tx, pageId: string): void {
    const oldestKept = tx
      .select({ id: pageVersions.id })
      .from(pageVersions)
      .where(eq(pageVersions.pageId, pageId))
      .orderBy(desc(pageVersions.id))
      .limit(1)
      .offset(MAX_VERSIONS - 1)
      .get();
    if (oldestKept) {
      tx.delete(pageVersions)
        .where(
          and(
            eq(pageVersions.pageId, pageId),
            lt(pageVersions.id, oldestKept.id),
          ),
        )
        .run();
    }
  }

  /**
   * The page as it is now, as a saved version: changes not yet in one are
   * saved first, by whoever made them. Undefined for a page with no
   * version (an empty one) or that is gone.
   */
  keep(pageId: string): PageVersion | undefined {
    const author = this.#pending.get(pageId)?.author ?? 'user';
    const saved = this.#withDoc(pageId, (doc) =>
      this.#db.transaction((tx) => this.save(tx, pageId, doc, author)),
    );
    if (saved) {
      this.#clear(pageId);
      this.#saved(pageId);
    }
    const latest = this.#db
      .select({
        id: pageVersions.id,
        createdAt: pageVersions.createdAt,
        author: pageVersions.author,
        restoredFrom: pageVersions.restoredFrom,
      })
      .from(pageVersions)
      .where(eq(pageVersions.pageId, pageId))
      .orderBy(desc(pageVersions.id))
      .limit(1)
      .get();
    return latest && toVersion(latest);
  }

  /** Saves every pending version now, such as when the host stops. */
  flush(): void {
    for (const slice of sliced([...this.#pending.keys()])) this.#settle(slice);
  }

  /** Forgets a page's pending changes: deleted, or just saved as a version. */
  forget(pageId: string): void {
    this.#clear(pageId);
  }

  #clear(pageId: string): void {
    const pending = this.#pending.get(pageId);
    if (pending) clearTimeout(pending.timer);
    this.#pending.delete(pageId);
  }

  /** Saves the pending versions of `pageIds` in one transaction. */
  #settle(pageIds: readonly string[]): void {
    const settling = pageIds.flatMap((pageId) => {
      const pending = this.#pending.get(pageId);
      if (!pending) return [];
      this.#clear(pageId);
      return [{ pageId, author: pending.author }];
    });
    if (settling.length === 0) return;
    const docs: Y.Doc[] = [];
    let saved: Set<string>;
    try {
      const states = this.#load(settling.map((item) => item.pageId));
      const items: VersionToSave[] = [];
      for (const { pageId, author } of settling) {
        const state = states.get(pageId);
        if (!state) continue;
        // A guid of its own: a random one costs more than reading many a row.
        const doc = new Y.Doc({ guid: pageId });
        docs.push(doc);
        try {
          Y.applyUpdate(doc, state);
          items.push({ pageId, doc, author });
        } catch (error) {
          console.error(
            '[host] could not read a page to save a version',
            error,
          );
        }
      }
      saved = this.#db.transaction((tx) => this.saveMany(tx, items));
    } catch (error) {
      // A closed database during shutdown, for one; the page itself is safe.
      console.error('[host] could not save a page version', error);
      return;
    } finally {
      for (const doc of docs) doc.destroy();
    }
    for (const pageId of saved) this.#saved(pageId);
  }

  /** Runs `use` on the page's stored document; undefined once it is gone. */
  #withDoc<T>(pageId: string, use: (doc: Y.Doc) => T): T | undefined {
    const state = this.#load([pageId]).get(pageId);
    if (!state) return undefined;
    // A guid of its own: a random one costs more than reading many a row.
    const doc = new Y.Doc({ guid: pageId });
    try {
      Y.applyUpdate(doc, state);
      return use(doc);
    } finally {
      doc.destroy();
    }
  }
}

/**
 * Puts the content of the stored version `state` in place of `doc`'s own,
 * as one change on top of it, for a restore.
 */
export function putBackContent(doc: Y.Doc, state: Uint8Array): void {
  const old = new Y.Doc();
  try {
    Y.applyUpdate(old, state);
    const content = doc.getXmlFragment(PAGE_CONTENT_FIELD);
    doc.transact(() => {
      content.delete(0, content.length);
      content.insert(
        0,
        old
          .getXmlFragment(PAGE_CONTENT_FIELD)
          .toArray()
          .map((node) => node.clone() as Y.XmlElement | Y.XmlText),
      );
    });
  } finally {
    old.destroy();
  }
}

/** True for no row, or a row with no values yet, as a new row starts. */
const isEmptyRow = (values: RowValues | null): boolean =>
  values === null || Object.keys(values).length === 0;

/** True for a page with no content at all, as a new page starts. */
function isEmpty(doc: Y.Doc): boolean {
  return doc.getXmlFragment(PAGE_CONTENT_FIELD).length === 0;
}
