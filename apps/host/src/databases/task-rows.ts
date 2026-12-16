import type {
  DatabaseRow,
  Property,
  PropertyValue,
  RowAuthor,
  RowProperties,
  RowValues,
} from '@ariadne/contracts';
import { eq, inArray } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { tasks } from '../db/schema.ts';
import { sliced } from '../page-rows.ts';
import { showComputed } from './formulas.ts';
import { propertiesOf } from './property-reads.ts';
import { showLinks } from './relations.ts';
import { taskRowsAmong } from './task-values.ts';

/*
 * A project's tasks as a database (#1162): each task is a row of its
 * project's tasks, whose id is the project's. Tasks keep their own table
 * and store, which writes their values (keeping their activity and telling
 * the task views); this reads them as a row page's are read.
 */

type Reader = Pick<WorkspaceDb, 'select'>;

/** What the databases module needs of the task store, which it gives. */
export interface TaskRows {
  onChange(
    listener: (change: {
      kind: string;
      origin?: unknown;
      /** Rows a task's two-way relation changed, by database (#1166). */
      linked?: ReadonlyMap<string, readonly string[]>;
    }) => void,
  ): unknown;
  /** Sets task `id`'s values by property id; null takes one off. */
  setFields(
    id: string,
    fields: { fieldValues: Record<string, PropertyValue | null> },
    origin?: unknown,
  ): unknown;
  fields: {
    /** Task properties changed here: the task views read them again. */
    told(origin: unknown): void;
    /** Task properties changed in the task store (the Fields dialog). */
    onProperties(
      listener: (projectId: string, origin: unknown) => void,
    ): unknown;
  };
}

/**
 * The database task `id` is a row of: its project. Null for a task in no
 * project, undefined when `id` is no task.
 */
export function taskDatabaseOf(
  tx: Reader,
  id: string,
): string | null | undefined {
  return tx
    .select({ projectId: tasks.projectId })
    .from(tasks)
    .where(eq(tasks.id, id))
    .get()?.projectId;
}

/**
 * Task `id` as a row of its project's tasks, with every task property and
 * its values, rollups and formulas worked out (#1166); null when it is no
 * task, or in no project.
 */
export function readTaskRow(tx: Reader, id: string): RowProperties | null {
  const projectId = taskDatabaseOf(tx, id);
  if (!projectId) return null;
  const own = propertiesOf(tx, projectId);
  const [row] = taskRowsAmong(tx, projectId, own, [id]);
  if (!row) return null;
  showLinks(tx, own, [row]);
  showComputed(tx, own, [row]);
  return {
    databaseId: projectId,
    properties: own,
    values: row.values,
    filled: row.filled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    createdBy: row.createdBy,
    editedBy: row.editedBy,
  };
}

/** Reads tasks `ids` as rows of their projects' tasks, a project at a time. */
function forEachProject(
  tx: Reader,
  ids: readonly string[],
  visit: (properties: Property[], rows: DatabaseRow[]) => void,
): void {
  const byProject = new Map<string, string[]>();
  for (const slice of sliced(ids)) {
    for (const task of tx
      .select({ id: tasks.id, projectId: tasks.projectId })
      .from(tasks)
      .where(inArray(tasks.id, slice))
      .all()) {
      if (task.projectId === null) continue;
      byProject.set(task.projectId, [
        ...(byProject.get(task.projectId) ?? []),
        task.id,
      ]);
    }
  }
  for (const [projectId, own] of byProject) {
    const properties = propertiesOf(tx, projectId);
    if (properties.length === 0) continue;
    const rows = taskRowsAmong(tx, projectId, properties, own);
    showLinks(tx, properties, rows);
    showComputed(tx, properties, rows);
    visit(properties, rows);
  }
}

/**
 * Tasks `ids` as rows of their projects' tasks, by id, with links shown and
 * rollups, formulas, IDs and authors worked out (#1166): what agents read.
 * Tasks in no project are left out.
 */
export function shownTaskRows(
  tx: Reader,
  ids: readonly string[],
): Map<string, DatabaseRow> {
  const shown = new Map<string, DatabaseRow>();
  forEachProject(tx, ids, (_, rows) => {
    for (const row of rows) shown.set(row.id, row);
  });
  return shown;
}

/** What the host works out for a task: the values and authors it doesn't store. */
export interface WorkedOut {
  id: string;
  /** Rollups, formulas and IDs, by property id. */
  values: RowValues;
  createdBy: RowAuthor;
  editedBy: RowAuthor;
}

const WORKED_OUT: ReadonlySet<string> = new Set(['rollup', 'formula', 'id']);

/**
 * Only what tasks `ids` don't store: their rollups, formulas, IDs and
 * authors, by task, for the Tasks table (#1185). Tasks in no project, or in
 * one without properties, are left out.
 */
export function workedOutTaskValues(
  tx: Reader,
  ids: readonly string[],
): WorkedOut[] {
  const found: WorkedOut[] = [];
  forEachProject(tx, ids, (properties, rows) => {
    const computed = properties.filter((p) => WORKED_OUT.has(p.type));
    for (const row of rows) {
      const values: RowValues = {};
      for (const { id } of computed) {
        const value = row.values[id];
        if (value !== undefined) values[id] = value;
      }
      found.push({
        id: row.id,
        values,
        createdBy: row.createdBy,
        editedBy: row.editedBy,
      });
    }
  });
  return found;
}
