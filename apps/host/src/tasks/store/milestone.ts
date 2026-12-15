import type { Milestone } from '@ariadne/contracts';
import { eq } from 'drizzle-orm';
import { milestones } from '../../db/schema.ts';
import { TaskError, type TaskRow, type Tx } from './rows.ts';

export type MilestoneRow = typeof milestones.$inferSelect;

export const toMilestone = ({
  id,
  projectId,
  name,
  description,
  targetDate,
  completedAt,
}: MilestoneRow): Milestone => ({
  id,
  projectId,
  name,
  description,
  targetDate,
  completedAt,
});

export function requireMilestone(tx: Tx, id: string): MilestoneRow {
  const row = tx.select().from(milestones).where(eq(milestones.id, id)).get();
  if (!row) throw new TaskError('Milestone not found');
  return row;
}

/**
 * The milestone task `before` ends up in once `after` (its other changes)
 * is applied, as a change to its row. A milestone belongs to one project, so a task that
 * changes project leaves it; asking for one of another project is refused.
 */
export function milestoneChange(
  tx: Tx,
  before: TaskRow,
  after: Partial<Pick<TaskRow, 'projectId'>>,
  requested: string | null | undefined,
): Partial<Pick<TaskRow, 'milestoneId'>> {
  const projectId =
    after.projectId === undefined ? before.projectId : after.projectId;
  const moved = projectId !== before.projectId;
  const wanted =
    requested !== undefined ? requested : moved ? null : before.milestoneId;
  if (wanted === before.milestoneId) return {};
  if (wanted !== null) {
    const milestone = requireMilestone(tx, wanted);
    if (milestone.projectId !== projectId)
      throw new TaskError(
        `${milestone.name} is a milestone of another project.`,
      );
  }
  return { milestoneId: wanted };
}
