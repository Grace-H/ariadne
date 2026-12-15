import {
  byTargetDate,
  isOverdue,
  type Milestone,
  type Project,
  type Task,
} from '@ariadne/contracts';
import { dueText } from '../tasks/task-fields.ts';

/** How many of a milestone's tasks are done, of how many. */
export interface MilestoneTally {
  done: number;
  total: number;
}

/**
 * The tasks counting towards each milestone, by its id: the done ones and
 * all. Epics only group other tasks, which count on their own.
 */
export function milestoneTallies(
  tasks: readonly Task[],
): Map<string, MilestoneTally> {
  const tallies = new Map<string, MilestoneTally>();
  for (const task of tasks) {
    if (task.milestoneId === null || task.kind === 'epic' || task.archived)
      continue;
    const tally = tallies.get(task.milestoneId) ?? { done: 0, total: 0 };
    tally.total += 1;
    if (task.status === 'done') tally.done += 1;
    tallies.set(task.milestoneId, tally);
  }
  return tallies;
}

/** `Overdue, 3 days ago`, `Due Friday`, or `Completed 14 Dec`. */
export function milestoneTiming(milestone: Milestone, today: string): string {
  if (milestone.completedAt) {
    return `Completed ${dueText(milestone.completedAt.slice(0, 10), today)}`;
  }
  const day = dueText(milestone.targetDate, today);
  return isOverdue(milestone, today) ? `Overdue, ${day}` : `Due ${day}`;
}

/** Open milestones first by day, then completed ones by day. */
export function milestoneOrder(milestones: readonly Milestone[]): Milestone[] {
  return byTargetDate(milestones).sort(
    (a, b) => Number(a.completedAt !== null) - Number(b.completedAt !== null),
  );
}

/**
 * The milestones a task can be put in, as picker choices: none, and every
 * milestone of its project by day. A milestone it is in that is gone from
 * the list still shows, so the field says where it is.
 */
export function milestoneChoices(
  milestones: readonly Milestone[],
  task: Pick<Task, 'projectId' | 'milestoneId'>,
): { value: string; text: string; disabled: boolean }[] {
  const own = byTargetDate(
    milestones.filter((m) => m.projectId === task.projectId),
  );
  const choices = [
    { value: '', text: 'No milestone', disabled: false },
    ...own.map((milestone) => ({
      value: milestone.id,
      text: milestone.completedAt
        ? `${milestone.name} (completed)`
        : milestone.name,
      disabled: false,
    })),
  ];
  if (task.milestoneId && !choices.some((c) => c.value === task.milestoneId)) {
    choices.push({
      value: task.milestoneId,
      text: 'Milestone',
      disabled: true,
    });
  }
  return choices;
}

/**
 * The milestone filter's choices, as value and text. Among every project's
 * tasks a milestone is named with its project, since two projects may both
 * have a Beta.
 */
export function milestoneFilterOptions(
  milestones: readonly Milestone[],
  projects: readonly Pick<Project, 'id' | 'name'>[],
  projectId: string | undefined,
): [string, string][] {
  const named = (milestone: Milestone): [string, string] => {
    const project = projects.find((p) => p.id === milestone.projectId);
    return [
      milestone.id,
      projectId === undefined && project
        ? `${milestone.name} (${project.name})`
        : milestone.name,
    ];
  };
  return [
    ['any', 'Any milestone'],
    ['none', 'No milestone'],
    ...byTargetDate(
      milestones.filter(
        (m) => projectId === undefined || m.projectId === projectId,
      ),
    ).map(named),
  ];
}
