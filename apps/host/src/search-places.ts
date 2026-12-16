import type { MeaningHit } from '@ariadne/contracts';
import type { WorkspaceDb } from './db/index.ts';

type Source = 'pages' | 'tasks' | 'conversations';

/** Each name is cut here so a pathological title cannot grow a row. */
const MAX_PART = 200;

interface Place {
  id: string;
  project: string | null;
  parent: string | null;
}

/** Look up names only for the final ranked slice, including key and near matches. */
function places(db: WorkspaceDb, source: Source, ids: string[]) {
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const pages = source === 'pages';
  const rows = db.$client
    .prepare<[string], Place>(
      `SELECT item.id, p.name AS project, ${pages ? 'parent.title' : 'NULL'} AS parent
     FROM ${source} item
     LEFT JOIN projects p ON p.id = item.project_id
     ${pages ? '/* a trashed parent still names the place */ LEFT JOIN pages parent ON parent.id = item.parent_id' : ''}
     WHERE item.id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(ids));
  for (const { id, project, parent } of rows) {
    const name = (project ?? 'No project').slice(0, MAX_PART);
    names.set(
      id,
      parent === null
        ? name
        : `${name} › ${parent.slice(0, MAX_PART) || 'Untitled'}`,
    );
  }
  return names;
}

/**
 * `hits` with where each lives, looked up for the first `shown` alone: a
 * search that counts to its total (`search.run`) lists only those.
 */
export function withPlaces<T extends { id: string }>(
  db: WorkspaceDb,
  source: Source,
  hits: T[],
  shown = hits.length,
) {
  const names = places(
    db,
    source,
    hits.slice(0, shown).map((hit) => hit.id),
  );
  return hits.map((hit) => ({ ...hit, place: names.get(hit.id) }));
}

export function meaningPlaces(
  db: WorkspaceDb,
  hits: MeaningHit[],
): MeaningHit[] {
  const ids = (kind: MeaningHit['kind']) =>
    hits.filter((hit) => hit.kind === kind).map((hit) => hit.id);
  const names = {
    page: places(db, 'pages', ids('page')),
    task: places(db, 'tasks', ids('task')),
  };
  return hits.map((hit) => ({ ...hit, place: names[hit.kind].get(hit.id) }));
}
