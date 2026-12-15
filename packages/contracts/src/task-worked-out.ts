import { z } from 'zod';
import { RowAuthor, RowValues } from './databases.ts';
import { TaskId } from './tasks.ts';

/** Most tasks `tasks.workedOut` answers for in one call. */
export const MAX_WORKED_OUT_TASKS = 1000;

/** A task's worked-out property values and authors (`tasks.workedOut`). */
export const WorkedOutTask = z.object({
  id: TaskId,
  /** Rollups, formulas and IDs, by property id. */
  values: RowValues,
  createdBy: RowAuthor,
  editedBy: RowAuthor,
});
export type WorkedOutTask = z.infer<typeof WorkedOutTask>;

export const TaskWorkedOutMethods = {
  /**
   * What the host works out for tasks, not stored with them (#1185): their
   * rollups, formulas, IDs and authors, for the Tasks table. Tasks in no
   * project are left out; at most `MAX_WORKED_OUT_TASKS` at a time.
   */
  'tasks.workedOut': {
    params: z.object({ ids: z.array(TaskId).max(MAX_WORKED_OUT_TASKS) }),
    result: z.object({ rows: z.array(WorkedOutTask) }),
  },
};
