import { hasSpan, storedSpan, type SearchSpan } from '@ariadne/contracts';
import { z } from 'zod';
import type { WorkspaceDb } from './db/index.ts';
import type { MeaningFilter } from './semantic.ts';

/** Where a search over pages or tasks looks, and how many it may return. */
export interface SearchScope extends SearchSpan {
  limit: number;
  /** Only this project's items; undefined searches them all. */
  projectId?: string | undefined;
  /** How many of the first hits are listed and need a place; all when not told. */
  shown?: number | undefined;
}

/**
 * SQL terms, each starting with `AND`, that keep rows to `scope`'s
 * project (in `project`) and span (on `changed`, stored by `toISOString`),
 * with the values for their `?`s. Without a project, rows of archived
 * projects are left out. Column names come from code, never input.
 */
export function scopeTerms(
  scope: Omit<SearchScope, 'limit'>,
  { project, changed }: { project?: string; changed: string },
): { sql: string; args: string[] } {
  const terms: string[] = [];
  const args: string[] = [];
  if (project !== undefined && scope.projectId !== undefined) {
    terms.push(`AND ${project} = ?`);
    args.push(scope.projectId);
  } else if (project !== undefined) {
    terms.push(
      `AND (${project} IS NULL OR ${project} NOT IN (SELECT id FROM projects WHERE archived_at IS NOT NULL))`,
    );
  }
  const span = storedSpan(scope);
  if (span.after !== undefined) {
    terms.push(`AND ${changed} >= ?`);
    args.push(span.after);
  }
  if (span.before !== undefined) {
    terms.push(`AND ${changed} < ?`);
    args.push(span.before);
  }
  return { sql: terms.join(' '), args };
}

/**
 * The words every search reads, as agents are told them (the same as the
 * search window's, `parseSearchWords` in `@ariadne/database`).
 */
export const SEARCH_WORDS_NOTE =
  'The query reads "an exact phrase" (the words together, in order), -word (leaves out what holds it) and in:title (looks in titles only), beside plain words; -word needs a word or phrase beside it.';

/** The agents' way to give a span: whole days, in the user's time zone. */
export const DaySpanInput = {
  after: z.iso
    .date()
    .optional()
    .describe('Only what last changed on this day (YYYY-MM-DD) or later.'),
  before: z.iso
    .date()
    .optional()
    .describe('Only what last changed before this day (YYYY-MM-DD).'),
};

/** What a search by meaning keeps to. */
export interface MeaningScope extends Omit<SearchScope, 'limit'> {
  kind?: 'page' | 'task' | undefined;
}

/**
 * Which pages and tasks a search by meaning may return under `scope`, or
 * undefined when it keeps them all. Pages in the trash, and without a
 * project in scope those of archived projects, are never kept.
 */
export function meaningFilter(
  db: WorkspaceDb,
  { kind, ...scope }: MeaningScope,
): MeaningFilter | undefined {
  if (
    kind === undefined &&
    scope.projectId === undefined &&
    !hasSpan(scope) &&
    !anyArchived(db)
  )
    return undefined;
  const terms = scopeTerms(scope, {
    project: 'project_id',
    changed: 'updated_at',
  });
  const sqlite = db.$client;
  const found = {
    page: sqlite.prepare(`SELECT 1 FROM live_pages WHERE id = ? ${terms.sql}`),
    task: sqlite.prepare(`SELECT 1 FROM tasks WHERE id = ? ${terms.sql}`),
  };
  return (itemKind, id) =>
    (kind === undefined || kind === itemKind) &&
    found[itemKind].get(id, ...terms.args) !== undefined;
}

/** Whether any project is archived, so a search must leave some out. */
function anyArchived(db: WorkspaceDb): boolean {
  return (
    db.$client
      .prepare('SELECT 1 FROM projects WHERE archived_at IS NOT NULL LIMIT 1')
      .get() !== undefined
  );
}
