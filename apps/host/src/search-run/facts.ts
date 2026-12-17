import {
  daySpan,
  type HostSearchKind,
  type SearchIs,
  type SearchQuery,
  type TaskPriority,
  type TaskStatus,
} from '@ariadne/contracts';
import type { WorkspaceDb } from '../db/index.ts';
import type { KindHit } from './sources.ts';

/** What `created:` and `is:` read of a page, task or chat. */
interface ItemFacts {
  created: string;
  archived: boolean;
  starred: boolean;
  /** A task's own; none for a page or chat. */
  priority?: TaskPriority;
  status?: TaskStatus;
}

/**
 * The facts of pages, tasks and chats by id: a hit of these carries none
 * (or not all), so the filters look them up, once for all hits of a kind.
 */
export interface SearchFacts {
  page?(ids: readonly string[]): Map<string, ItemFacts>;
  task?(ids: readonly string[]): Map<string, ItemFacts>;
  chat?(ids: readonly string[]): Map<string, ItemFacts>;
}

interface FactRow {
  id: string;
  created: string;
  archived: number;
  starred: number;
  priority: TaskPriority | null;
  status: TaskStatus | null;
}

/** What each table calls its archived flag, and its kind in `favourites`. */
const SOURCES = {
  page: { table: 'pages', archived: 'archived_at IS NOT NULL', star: 'page' },
  task: {
    table: 'tasks',
    archived: "archive_state = 'archived'",
    star: 'task',
  },
  chat: { table: 'conversations', archived: '0', star: 'conversation' },
} as const;

/** Looks up the facts of `kind`'s rows `ids`, in one statement. */
function factsIn(
  db: WorkspaceDb,
  kind: keyof typeof SOURCES,
  ids: readonly string[],
): Map<string, ItemFacts> {
  const facts = new Map<string, ItemFacts>();
  if (ids.length === 0) return facts;
  const { table, archived, star } = SOURCES[kind];
  const task = kind === 'task';
  const rows = db.$client
    .prepare<[string], FactRow>(
      `SELECT t.id AS id, t.created_at AS created, (${archived}) AS archived,
         EXISTS (SELECT 1 FROM favourites f
                 WHERE f.kind = '${star}' AND f.item_id = t.id) AS starred,
         ${task ? 't.priority' : 'NULL'} AS priority,
         ${task ? 't.status' : 'NULL'} AS status
       FROM ${table} t WHERE t.id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids));
  for (const row of rows) {
    facts.set(row.id, {
      created: row.created,
      archived: row.archived === 1,
      starred: row.starred === 1,
      ...(row.priority ? { priority: row.priority } : {}),
      ...(row.status ? { status: row.status } : {}),
    });
  }
  return facts;
}

/** The lookups of pages, tasks and chats in `db`. */
export function searchFactsOf(db: WorkspaceDb): SearchFacts {
  return {
    page: (ids) => factsIn(db, 'page', ids),
    task: (ids) => factsIn(db, 'task', ids),
    chat: (ids) => factsIn(db, 'chat', ids),
  };
}

/** Whether `query` holds a filter that reads facts or hit fields. */
const hasFactFilters = (query: SearchQuery): boolean =>
  query.status !== undefined ||
  query.priority !== undefined ||
  query.from !== undefined ||
  query.created !== undefined ||
  (query.is?.length ?? 0) > 0;

type Loose = Record<string, unknown>;

/** The time a hit of a kind that holds its own date was made. */
function ownCreated(kind: HostSearchKind, hit: Loose): string | undefined {
  const field = kind === 'run' ? 'createdAt' : kind === 'mail' ? 'date' : '';
  const value = hit[field];
  return typeof value === 'string' ? value : undefined;
}

/** Whether a mail hit's sender has `from` in its name or address. */
function sentBy(hit: Loose, from: string): boolean {
  const sender = hit['from'] as { name?: string; address?: string } | undefined;
  const wanted = from.toLowerCase();
  return [sender?.name, sender?.address].some((part) =>
    part?.toLowerCase().includes(wanted),
  );
}

/** Whether a task, page or chat with `status` and `fact` is what `flag` says. */
function isFlag(
  flag: SearchIs,
  status: TaskStatus | undefined,
  fact: ItemFacts | undefined,
  hit: Loose,
): boolean {
  switch (flag) {
    case 'open':
      return status !== undefined && status !== 'done';
    case 'done':
      return status === 'done';
    case 'starred':
      return fact?.starred === true;
    case 'archived':
      return fact?.archived === true;
    case 'unread':
      return hit['seen'] === false;
  }
}

/** Whether a hit has the `status:`, `priority:` and `from:` of `query`. */
function holdsFields(
  query: SearchQuery,
  hit: Loose,
  status: TaskStatus | undefined,
  fact: ItemFacts | undefined,
): boolean {
  return (
    (!query.status || status === query.status) &&
    (!query.priority || fact?.priority === query.priority) &&
    (!query.from || sentBy(hit, query.from))
  );
}

/**
 * The hits of `kind` that hold what `query` asks beyond words: a task's
 * `status:` and `priority:`, a mail's `from:`, the `is:` flags and
 * `created:`. Kinds that can't hold a filter never get here (`canMatch`).
 */
export function narrowedHits<K extends HostSearchKind>(
  kind: K,
  hits: KindHit<K>[],
  query: SearchQuery,
  facts: SearchFacts,
): KindHit<K>[] {
  if (!hasFactFilters(query) || hits.length === 0) return hits;
  const known = (hit: object) => hit as Loose;
  const lookFor =
    kind === 'page' || kind === 'task' || kind === 'chat'
      ? (facts as Record<string, SearchFacts['page']>)[kind]
      : undefined;
  const lookup = lookFor?.(hits.map((hit) => known(hit)['id'] as string));
  const since = query.created && daySpan({ after: query.created.day }).after;
  const from = since === undefined ? undefined : Date.parse(since);
  return hits.filter((hit) => {
    const loose = known(hit);
    const fact = lookup?.get(loose['id'] as string);
    const status = (loose['status'] as TaskStatus | undefined) ?? fact?.status;
    const made = fact?.created ?? ownCreated(kind, loose);
    return (
      holdsFields(query, loose, status, fact) &&
      (from === undefined ||
        (made !== undefined && Date.parse(made) >= from)) &&
      (query.is ?? []).every((flag) => isFlag(flag, status, fact, loose))
    );
  });
}
