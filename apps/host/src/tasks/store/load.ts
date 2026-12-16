import type { Task } from '@ariadne/contracts';
import { inArray, ne, or } from 'drizzle-orm';
import { taskBlocks, tasks } from '../../db/schema.ts';
import { blockersOf } from './blocks.ts';
import { valuesOf } from './field-values.ts';
import { labelsOf } from './queries.ts';
import { statusIdOfRow, statusesByProject } from './status.ts';
import { boardOrder, toTask, type TaskRow, type Tx } from './rows.ts';

export function listTasks(tx: Tx, includeArchived: boolean): Task[] {
  const active = includeArchived
    ? undefined
    : ne(tasks.archiveState, 'archived');
  const rows = tx.select().from(tasks).where(active).all().sort(boardOrder);
  return loadTasks(tx, rows, true);
}

/**
 * Tasks from their rows, with their labels, custom field values and
 * blockers. Reads those for every task at once when `rows` is all of them.
 */
export function loadTasks(
  tx: Tx,
  rows: readonly TaskRow[],
  every = false,
): Task[] {
  const ids = every ? undefined : rows.map((row) => row.id);
  const labels = labelsOf(tx, ids);
  const filled = new Map<string, string[]>();
  const values = valuesOf(tx, ids, filled);
  const blockers = blockersOf(tx, ids);
  const statuses = statusesByProject(tx);
  return rows.map((row) =>
    toTask(row, {
      filled: filled.get(row.id),
      labels: labels.get(row.id),
      fieldValues: values.get(row.id),
      blockedBy: blockers.get(row.id),
      statusId: statusIdOfRow(row, statuses),
    }),
  );
}

/**
 * The tasks `ids` and those one step from them (their parents, the tasks
 * inside them and both sides of their blocking links), in board order: what
 * a few tasks' lines need, without reading every task.
 */
export function loadAround(tx: Tx, ids: readonly string[]): Task[] {
  if (ids.length === 0) return [];
  const { blockedId, blockerId } = taskBlocks;
  const blockers = tx
    .select({ id: blockerId })
    .from(taskBlocks)
    .where(inArray(blockedId, ids));
  const blocked = tx
    .select({ id: blockedId })
    .from(taskBlocks)
    .where(inArray(blockerId, ids));
  const parents = tx
    .select({ id: tasks.parentId })
    .from(tasks)
    .where(inArray(tasks.id, ids));
  const rows = tx
    .select()
    .from(tasks)
    .where(
      or(
        inArray(tasks.id, ids),
        inArray(tasks.parentId, ids),
        inArray(tasks.id, parents),
        inArray(tasks.id, blockers),
        inArray(tasks.id, blocked),
      ),
    )
    .all()
    .sort(boardOrder);
  return loadTasks(tx, rows);
}
