import { eq } from 'drizzle-orm';
import { tasks } from '../../db/schema.ts';
import type { TaskActivityLog } from '../activity/log.ts';
import { now, type Tx } from './rows.ts';

/**
 * Takes every task of project `projectId` out of it, noting the change in
 * their activity; true when there were any.
 */
export function detachFromProject(
  tx: Tx,
  activity: TaskActivityLog,
  projectId: string,
  origin?: unknown,
): boolean {
  const inProject = eq(tasks.projectId, projectId);
  const ids = tx.select({ id: tasks.id }).from(tasks).where(inProject).all();
  const watched = activity.watch(
    tx,
    ids.map((row) => row.id),
  );
  tx.update(tasks)
    .set({ projectId: null, updatedAt: now() })
    .where(inProject)
    .run();
  activity.record(tx, watched, origin);
  return ids.length > 0;
}
