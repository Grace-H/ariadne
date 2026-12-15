import type { Page } from '@ariadne/contracts';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type * as Y from 'yjs';
import type { WorkspaceDb } from '../db/index.ts';
import { projectContext } from '../db/project-context-schema.ts';
import { pages as pageRows } from '../db/schema.ts';
import { livePage, topLevelIds } from '../page-lookup.ts';
import { editPage } from '../page-edit.ts';
import type { PageStore } from '../pages.ts';
import type { ProjectStore } from '../projects.ts';

/** The `project_context` columns that hold a page a project keeps. */
type PageColumn = 'instructionsPageId' | 'memoryPageId';

/** What differs between the pages a project keeps. */
export interface PageSlotSpec {
  /** The `project_context` column the page's id is kept in. */
  column: PageColumn;
  title: string;
  /** Writes the starting content of a new page. */
  fill: (doc: Y.Doc) => void;
  /**
   * Where a new page goes among the project's other top-level pages
   * (`others`, in order, without the new page).
   */
  place: (others: string[], projectId: string) => number;
}

/**
 * One page a project keeps in a `project_context` column (its Instructions,
 * its Memory): which page it is, whether it is live, which project it
 * belongs to, and making it. Every lookup reads single rows, never the
 * whole page tree.
 */
export class PageSlot {
  readonly #db: WorkspaceDb;
  readonly #pages: PageStore;
  readonly #projects: ProjectStore;
  readonly #spec: PageSlotSpec;

  constructor(
    deps: { db: WorkspaceDb; pages: PageStore; projects: ProjectStore },
    spec: PageSlotSpec,
  ) {
    this.#db = deps.db;
    this.#pages = deps.pages;
    this.#projects = deps.projects;
    this.#spec = spec;
  }

  get #column() {
    return projectContext[this.#spec.column];
  }

  /**
   * The id of the page while it is out of the trash: one lookup, so each
   * chat and run start stays cheap however many pages the workspace has.
   */
  liveId(projectId: string): string | undefined {
    return this.#db
      .select({ id: pageRows.id })
      .from(projectContext)
      .innerJoin(pageRows, eq(pageRows.id, this.#column))
      .where(
        and(
          eq(projectContext.projectId, projectId),
          isNull(pageRows.trashedAt),
        ),
      )
      .get()?.id;
  }

  /**
   * The project's page, unless it has none or it is in the trash. One
   * restored from the trash after a new one was made stays an ordinary
   * page.
   */
  page(projectId: string): Page | undefined {
    const id = this.liveId(projectId);
    return id === undefined ? undefined : livePage(this.#db, id);
  }

  /** Every project that keeps this page, trashed or not. */
  projectsWithPages(): { projectId: string; pageId: string }[] {
    return this.#db
      .select({ projectId: projectContext.projectId, pageId: this.#column })
      .from(projectContext)
      .where(isNotNull(this.#column))
      .all()
      .flatMap(({ projectId, pageId }) =>
        pageId === null ? [] : [{ projectId, pageId }],
      );
  }

  /** The project whose page `pageId` is, if any. */
  projectOfPage(pageId: string): string | undefined {
    return this.#db
      .select({ projectId: projectContext.projectId })
      .from(projectContext)
      .where(eq(this.#column, pageId))
      .get()?.projectId;
  }

  /** The project's page, made first if there is none. */
  open(projectId: string): Page {
    // Refuses a project that is gone.
    this.#projects.get(projectId);
    const found = this.page(projectId);
    if (found) return found;
    const { column, title, fill, place } = this.#spec;
    return this.#pages.hold(() =>
      this.#db.transaction(() => {
        const made = this.#pages.create(null, title, undefined, projectId);
        editPage(this.#pages, made.id, fill);
        const others = topLevelIds(this.#db, projectId).filter(
          (id) => id !== made.id,
        );
        const page = this.#pages
          .move(made.id, null, place(others, projectId), undefined, projectId)
          .find((each) => each.id === made.id);
        this.#db
          .insert(projectContext)
          .values({ projectId, [column]: made.id })
          .onConflictDoUpdate({
            target: projectContext.projectId,
            set: { [column]: made.id },
          })
          .run();
        return page ?? made;
      }),
    );
  }
}
