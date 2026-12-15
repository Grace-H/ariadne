import { z } from 'zod';
import { ProjectId } from './projects.ts';

export const MilestoneId = z.uuid();
export type MilestoneId = z.infer<typeof MilestoneId>;

/** A milestone's name: one line, no surrounding spaces. */
export const MilestoneName = z
  .string()
  .transform((name) => name.replace(/\s+/g, ' ').trim())
  .pipe(z.string().min(1, 'Give the milestone a name.').max(80));

export const MAX_MILESTONE_DESCRIPTION = 2000;
export const MilestoneDescription = z
  .string()
  .trim()
  .max(MAX_MILESTONE_DESCRIPTION);

/** The day a milestone is due, as `YYYY-MM-DD` without a time or zone. */
export const MilestoneDate = z.iso.date();

/** Most milestones one project can have. */
export const MAX_PROJECT_MILESTONES = 200;

/**
 * A point a project works towards: a name, a target day and what it is for.
 * Tasks of the project can belong to one milestone each. A milestone is
 * done once it is completed, by hand; its tasks are not changed by that.
 */
export const Milestone = z.object({
  id: MilestoneId,
  projectId: ProjectId,
  name: z.string(),
  /** What reaching it means; empty for none. */
  description: z.string(),
  targetDate: MilestoneDate,
  /** When it was completed, or null while it is open. */
  completedAt: z.iso.datetime().nullable(),
});
export type Milestone = z.infer<typeof Milestone>;

/** Milestones in the order they fall due: by day, then name. */
export function byTargetDate<T extends Pick<Milestone, 'targetDate' | 'name'>>(
  milestones: readonly T[],
): T[] {
  return [...milestones].sort(
    (a, b) =>
      a.targetDate.localeCompare(b.targetDate) || a.name.localeCompare(b.name),
  );
}

/** Whether the milestone is open and its day is before `today`. */
export function isOverdue(
  milestone: Pick<Milestone, 'targetDate' | 'completedAt'>,
  today: string,
): boolean {
  return milestone.completedAt === null && milestone.targetDate < today;
}

export const MilestoneMethods = {
  /** Milestones of one project, or of every project, by target day. */
  'milestones.list': {
    params: z.object({ projectId: ProjectId.optional() }).nullish(),
    result: z.array(Milestone),
  },
  'milestones.create': {
    params: z.object({
      projectId: ProjectId,
      name: MilestoneName,
      targetDate: MilestoneDate,
      description: MilestoneDescription.default(''),
    }),
    result: Milestone,
  },
  /**
   * Renames a milestone, changes its day or description, or completes it
   * (`completed: true`) or opens it again. Fields left out stay as they are.
   */
  'milestones.update': {
    params: z.object({
      id: MilestoneId,
      name: MilestoneName.optional(),
      targetDate: MilestoneDate.optional(),
      description: MilestoneDescription.optional(),
      completed: z.boolean().optional(),
    }),
    result: Milestone,
  },
  /**
   * Deletes a milestone; its tasks stay, in no milestone. Returns the ids of
   * the tasks it held, so that `milestones.restore` can put them back.
   */
  'milestones.delete': {
    params: z.object({ id: MilestoneId }),
    result: z.object({
      milestone: Milestone,
      taskIds: z.array(z.uuid()),
    }),
  },
  /**
   * Brings back a milestone deleted just now, with the tasks it held that are
   * still in its project and in no milestone since. Returns how many.
   */
  'milestones.restore': {
    params: z.object({
      milestone: Milestone,
      taskIds: z.array(z.uuid()).max(5000),
    }),
    result: z.object({
      milestone: Milestone,
      restored: z.number().int().nonnegative(),
    }),
  },
} as const;
