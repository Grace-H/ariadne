import {
  byTargetDate,
  MAX_PROJECT_MILESTONES,
  type Milestone,
} from '@ariadne/contracts';
import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import type { WorkspaceDb } from '../db/index.ts';
import { milestones, tasks } from '../db/schema.ts';
import type { TaskActivityLog } from './activity/log.ts';
import { inMilestone } from './activity/reach.ts';
import { requireMilestone, toMilestone } from './store/milestone.ts';
import { requireProject, requireTask } from './store/queries.ts';
import { now, TaskError, type Tx } from './store/rows.ts';

/** A milestone's words and day, as `create` takes them. */
export interface MilestoneFields {
  name: string;
  targetDate: string;
  description: string;
}

/** Refuses another milestone in a project that already holds the most. */
function checkRoom(tx: Tx, projectId: string): void {
  const [{ held } = { held: 0 }] = tx
    .select({ held: count() })
    .from(milestones)
    .where(eq(milestones.projectId, projectId))
    .all();
  if (held >= MAX_PROJECT_MILESTONES)
    throw new TaskError(
      `A project can have ${MAX_PROJECT_MILESTONES} milestones at most.`,
    );
}

/**
 * Milestones: the points a project works towards, which its tasks count
 * towards. Changes reach clients as task changes, through `changed`.
 */
export class MilestoneStore {
  #db: WorkspaceDb;
  #changed: (origin: unknown) => void;
  #activity: TaskActivityLog;

  constructor(
    db: WorkspaceDb,
    changed: (origin: unknown) => void,
    activity: TaskActivityLog,
  ) {
    this.#db = db;
    this.#changed = changed;
    this.#activity = activity;
  }

  /** The milestones of project `projectId`, or of every project, by day. */
  list(projectId?: string): Milestone[] {
    const rows = this.#db
      .select()
      .from(milestones)
      .where(projectId ? eq(milestones.projectId, projectId) : undefined)
      .all();
    return byTargetDate(rows.map(toMilestone));
  }

  get(id: string): Milestone {
    return toMilestone(requireMilestone(this.#db, id));
  }

  create(
    projectId: string,
    fields: MilestoneFields,
    origin?: unknown,
  ): Milestone {
    const row = this.#db.transaction((tx) => {
      requireProject(tx, projectId);
      checkRoom(tx, projectId);
      const made = {
        id: randomUUID(),
        projectId,
        ...fields,
        completedAt: null,
        createdAt: now(),
      };
      tx.insert(milestones).values(made).run();
      return made;
    });
    this.#changed(origin);
    return toMilestone(row);
  }

  /**
   * Renames a milestone, changes its day or description, or completes it
   * (`completed: true`) or opens it again.
   */
  update(
    id: string,
    fields: {
      [K in keyof MilestoneFields]?: string | undefined;
    } & { completed?: boolean | undefined },
    origin?: unknown,
  ): Milestone {
    const row = this.#db.transaction((tx) => {
      const before = requireMilestone(tx, id);
      const { completed, ...words } = fields;
      const set = {
        name: words.name ?? before.name,
        targetDate: words.targetDate ?? before.targetDate,
        description: words.description ?? before.description,
        completedAt:
          completed === undefined
            ? before.completedAt
            : completed
              ? (before.completedAt ?? now())
              : null,
      };
      tx.update(milestones).set(set).where(eq(milestones.id, id)).run();
      return { ...before, ...set };
    });
    this.#changed(origin);
    return toMilestone(row);
  }

  /**
   * Deletes a milestone. Its tasks stay, in no milestone; their ids are
   * returned so that `restore` can put them back.
   */
  delete(
    id: string,
    origin?: unknown,
  ): { milestone: Milestone; taskIds: string[] } {
    const result = this.#db.transaction((tx) => {
      const before = requireMilestone(tx, id);
      const taskIds = inMilestone(tx, id);
      this.#activity.around(tx, taskIds, origin, () => {
        tx.update(tasks)
          .set({ milestoneId: null, updatedAt: now() })
          .where(eq(tasks.milestoneId, id))
          .run();
        tx.delete(milestones).where(eq(milestones.id, id)).run();
      });
      return { milestone: toMilestone(before), taskIds };
    });
    this.#changed(origin);
    return result;
  }

  /**
   * Brings back a deleted milestone, with the tasks it held that are still
   * in its project and in no milestone. Returns how many came back.
   */
  restore(
    milestone: Milestone,
    taskIds: readonly string[],
    origin?: unknown,
  ): { milestone: Milestone; restored: number } {
    const result = this.#db.transaction((tx) => {
      requireProject(tx, milestone.projectId);
      checkRoom(tx, milestone.projectId);
      const exists = tx
        .select({ id: milestones.id })
        .from(milestones)
        .where(eq(milestones.id, milestone.id))
        .get();
      if (exists) throw new TaskError('That milestone is already back.');
      tx.insert(milestones)
        .values({ ...milestone, createdAt: now() })
        .run();
      const back =
        taskIds.length === 0
          ? []
          : tx
              .select({ id: tasks.id })
              .from(tasks)
              .where(
                and(
                  inArray(tasks.id, [...taskIds]),
                  eq(tasks.projectId, milestone.projectId),
                  isNull(tasks.milestoneId),
                ),
              )
              .all()
              .map((row) => row.id);
      this.#activity.around(tx, back, origin, () => {
        if (back.length === 0) return;
        tx.update(tasks)
          .set({ milestoneId: milestone.id, updatedAt: now() })
          .where(inArray(tasks.id, back))
          .run();
      });
      return { milestone, restored: back.length };
    });
    this.#changed(origin);
    return result;
  }

  /** The milestone of every task, for the assistant's undo to compare. */
  assignments(): Map<string, string | null> {
    const rows = this.#db
      .select({ id: tasks.id, milestone: tasks.milestoneId })
      .from(tasks)
      .all();
    return new Map(rows.map((row) => [row.id, row.milestone]));
  }

  /**
   * Undoes what the assistant did to milestone `after`: puts `before` back
   * (or deletes the milestone it made) and the tasks it moved. Refused when
   * the milestone or a moved task has changed since.
   */
  undo(
    before: Milestone | null,
    after: Milestone,
    moved: readonly {
      id: string;
      before: string | null;
      after: string | null;
    }[],
    origin: unknown,
  ): void {
    this.#db.transaction((tx) => {
      const current = toMilestone(requireMilestone(tx, after.id));
      if (!isDeepStrictEqual(current, after))
        throw new TaskError('That milestone has changed since.');
      if (before) {
        const { name, description, targetDate, completedAt } = before;
        tx.update(milestones)
          .set({ name, description, targetDate, completedAt })
          .where(eq(milestones.id, after.id))
          .run();
      }
      const assigned = this.assignments();
      const restore = moved.filter((row) => assigned.get(row.id) === row.after);
      this.#activity.around(
        tx,
        restore.map((row) => row.id),
        origin,
        () => {
          for (const row of restore) {
            if (row.before) {
              const previous = requireMilestone(tx, row.before);
              if (previous.projectId !== requireTask(tx, row.id).projectId)
                throw new TaskError(
                  'A task can no longer go back to that milestone.',
                );
            }
            tx.update(tasks)
              .set({ milestoneId: row.before, updatedAt: now() })
              .where(eq(tasks.id, row.id))
              .run();
          }
        },
      );
      if (!before) {
        if (inMilestone(tx, after.id).length)
          throw new TaskError('Other tasks have joined that milestone since.');
        tx.delete(milestones).where(eq(milestones.id, after.id)).run();
      }
    });
    this.#changed(origin);
  }
}
