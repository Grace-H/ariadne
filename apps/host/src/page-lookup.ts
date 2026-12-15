import type { Page } from '@ariadne/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { WorkspaceDb } from './db/index.ts';
import { pages } from './db/schema.ts';
import { live, siblingsWhere, toPages } from './page-rows.ts';

/** One page, unless it is gone or in the trash: a single row read. */
export function livePage(
  db: Pick<WorkspaceDb, 'select'>,
  id: string,
): Page | undefined {
  const row = db
    .select()
    .from(pages)
    .where(and(eq(pages.id, id), live))
    .get();
  return row && toPages(db, [row])[0];
}

/** The ids of a project's top-level pages in order, from one query. */
export function topLevelIds(
  db: Pick<WorkspaceDb, 'select'>,
  projectId: string,
): string[] {
  return db
    .select({ id: pages.id })
    .from(pages)
    .where(siblingsWhere(null, projectId))
    .orderBy(asc(pages.position))
    .all()
    .map((row) => row.id);
}
