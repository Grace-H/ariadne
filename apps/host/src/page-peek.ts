import {
  PEEK_EXCERPT_CHARS,
  type PagePeek,
  type PageVersionAuthor,
} from '@ariadne/contracts';
import type { CommentStore } from './comments.ts';
import type { WorkspaceDb } from './db/index.ts';
import type { PageStore } from './pages.ts';
import { PageError } from './page-rows.ts';
import { stateText } from './search.ts';

/**
 * What the sidebar's peek shows about page `id` (#1224): the start of its
 * text, who changed it, when, and counts. It reads one page and never
 * changes anything, so a peek leaves no trace in History or Recent.
 */
export function pagePeek(db: WorkspaceDb, pages: PageStore) {
  return (id: string, comments: CommentStore): PagePeek =>
    peekOf(db, pages, comments, id);
}

function peekOf(
  db: WorkspaceDb,
  pages: PageStore,
  comments: CommentStore,
  id: string,
): PagePeek {
  const sqlite = db.$client;
  const row = sqlite
    .prepare(
      'SELECT created_at AS createdAt, updated_at AS updatedAt FROM live_pages WHERE id = ?',
    )
    .get(id) as { createdAt: string; updatedAt: string } | undefined;
  if (!row) throw new PageError('Page not found');
  const flat = stateText(pages.load(id)).replace(/\s+/g, ' ').trim();
  const count = (sql: string) =>
    (sqlite.prepare(sql).get(id) as { n: number }).n;
  // Who changed it last, then who has in its saved versions, then who made it.
  const by = sqlite
    .prepare('SELECT edited_by, created_by FROM page_authors WHERE page_id = ?')
    .get(id) as
    { edited_by: PageVersionAuthor; created_by: PageVersionAuthor } | undefined;
  const editors = [
    ...new Set([
      ...(by ? [by.edited_by] : []),
      ...pages.history(id).map((v) => v.author),
      ...(by ? [by.created_by] : []),
    ]),
  ];
  return {
    id,
    excerpt: flat.slice(0, PEEK_EXCERPT_CHARS),
    words: flat === '' ? 0 : flat.split(' ').length,
    // Pages inside it, at every depth, that are not in the trash.
    subpages: count(
      `WITH RECURSIVE inside(id) AS (
         SELECT id FROM live_pages WHERE parent_id = ?
         UNION ALL
         SELECT p.id FROM live_pages p JOIN inside ON p.parent_id = inside.id
       ) SELECT count(*) AS n FROM inside`,
    ),
    backlinks: count(
      `SELECT count(*) AS n FROM page_links
       JOIN live_pages p ON p.id = page_links.source_id
       WHERE page_links.target_id = ?`,
    ),
    openComments: comments
      .list(id)
      .filter((thread) => thread.resolvedAt === null).length,
    editors: editors.slice(0, 3),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
