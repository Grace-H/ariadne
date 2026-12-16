import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { WorkspaceDb } from './db/index.ts';
import { pages } from './db/schema.ts';
import { endPosition } from './page-positions.ts';
import {
  childrenOf,
  live,
  now,
  requireLive,
  sliced,
  subtreeIn,
} from './page-rows.ts';

export interface PageArchiveOptions {
  db: WorkspaceDb;
  /** Tells listeners the tree changed. */
  changed: (origin: unknown) => void;
}

/** A page that was archived itself, as the archive lists it. */
export interface ArchivedPage {
  id: string;
  title: string;
  projectId: string | null;
  archivedAt: string;
  /** Pages inside it that went with it. */
  subpages: number;
}

/**
 * The archive (#1226): pages you are done with leave the tree but stay in
 * search, links and backlinks. Archiving marks a page and every page inside
 * it with one time and touches nothing else, so a page keeps its parent,
 * project and position and undoing is the same write the other way.
 */
export class PageArchive {
  #db: WorkspaceDb;
  #changed: PageArchiveOptions['changed'];

  constructor({ db, changed }: PageArchiveOptions) {
    this.#db = db;
    this.#changed = changed;
  }

  /**
   * Archives page `id` and the pages inside it that are not archived yet.
   * Returns the ids that left the tree; none when `id` already was archived.
   */
  put(id: string, origin?: unknown): string[] {
    const archived = this.#db.transaction((tx) => {
      const root = requireLive(tx, id);
      if (root.archivedAt !== null) return [];
      const tree = childrenOf(
        tx
          .select({ id: pages.id, parentId: pages.parentId })
          .from(pages)
          .where(and(live, isNull(pages.archivedAt)))
          .all(),
      );
      const inside = subtreeIn(id, tree);
      const archivedAt = now();
      for (const slice of sliced(inside)) {
        tx.update(pages)
          .set({ archivedAt })
          .where(inArray(pages.id, slice))
          .run();
      }
      return inside;
    });
    if (archived.length > 0) this.#changed(origin);
    return archived;
  }

  /**
   * Puts archived page `id` back with the pages archived along with it.
   * When its parent is still archived it goes to the end of its project's
   * top level instead, since the tree would hide it there. Returns the ids
   * that came back; none when `id` is not archived.
   */
  restore(id: string, origin?: unknown): string[] {
    const restored = this.#db.transaction((tx) => {
      const root = requireLive(tx, id);
      if (root.archivedAt === null) return [];
      const same = childrenOf(
        tx
          .select({ id: pages.id, parentId: pages.parentId })
          .from(pages)
          .where(and(live, eq(pages.archivedAt, root.archivedAt)))
          .all(),
      );
      const back = subtreeIn(id, same);
      for (const slice of sliced(back)) {
        tx.update(pages)
          .set({ archivedAt: null })
          .where(inArray(pages.id, slice))
          .run();
      }
      const parent =
        root.parentId === null
          ? undefined
          : tx
              .select({ archivedAt: pages.archivedAt })
              .from(pages)
              .where(eq(pages.id, root.parentId))
              .get();
      if (parent?.archivedAt != null) {
        tx.update(pages)
          .set({
            parentId: null,
            position: endPosition(tx, {
              parentId: null,
              projectId: root.projectId,
            }),
          })
          .where(eq(pages.id, id))
          .run();
      }
      return back;
    });
    if (restored.length > 0) this.#changed(origin);
    return restored;
  }

  /** The archived pages that were archived themselves, newest first, with the pages inside each. */
  list(): ArchivedPage[] {
    const rows = this.#db
      .select()
      .from(pages)
      .where(and(live, isNotNull(pages.archivedAt)))
      .all();
    const children = childrenOf(rows);
    const archivedIds = new Set(rows.map((row) => row.id));
    return rows
      .filter((row) => row.parentId === null || !archivedIds.has(row.parentId))
      .sort((a, b) => b.archivedAt!.localeCompare(a.archivedAt!))
      .map((row) => ({
        id: row.id,
        title: row.title,
        projectId: row.projectId,
        archivedAt: row.archivedAt!,
        subpages: subtreeIn(row.id, children).length - 1,
      }));
  }
}
