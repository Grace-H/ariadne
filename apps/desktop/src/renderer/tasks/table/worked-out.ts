import {
  MAX_WORKED_OUT_TASKS,
  type Property,
  type WorkedOutTask,
} from '@ariadne/contracts';
import { latestAnswer } from '../../latest-answer.ts';
import type { TasksContext } from '../tasks-context.ts';

/*
 * The task properties the host works out (#1185): rollups, formulas, IDs
 * and who made or changed a task are not stored with a task, so the table
 * asks for them, once for all the rows it shows, whenever the tasks or the
 * properties changed or rows came into view that it has not asked for.
 * Values already shown stay until the new ones land, so nothing blanks.
 */

const WORKED_OUT_TYPES: ReadonlySet<string> = new Set([
  'rollup',
  'formula',
  'id',
  'createdBy',
  'editedBy',
]);

/** Whether any of `shown` is one the host works out. */
export const needsWorkedOut = (shown: readonly Property[]): boolean =>
  shown.some((property) => WORKED_OUT_TYPES.has(property.type));

export interface WorkedOut {
  /** The values the host last worked out, by task id. */
  readonly values: ReadonlyMap<string, WorkedOutTask>;
  /**
   * Asks for the rows' values when something changed since the last ask;
   * `ids` are the tasks the table shows. Draws again when they land.
   */
  sync(ids: readonly string[], connected: boolean): void;
  /** The next `sync` asks again: something the values read from changed. */
  stale(): void;
  /** Drops answers on their way: the table is closed. */
  close(): void;
}

export function createWorkedOut(context: TasksContext): WorkedOut {
  const answers = latestAnswer();
  let values: ReadonlyMap<string, WorkedOutTask> = new Map();
  // What the last ask was made from, to spot what changed since.
  let tasks: unknown;
  let properties: unknown;
  let covered = new Set<string>();

  async function fetch(ids: readonly string[]): Promise<void> {
    const asked = answers.ask();
    const chunks: string[][] = [];
    for (let at = 0; at < ids.length; at += MAX_WORKED_OUT_TASKS) {
      chunks.push(ids.slice(at, at + MAX_WORKED_OUT_TASKS));
    }
    try {
      const answered = await Promise.all(
        chunks.map((chunk) =>
          context.api.call('tasks.workedOut', { ids: chunk }),
        ),
      );
      if (asked.stale()) return;
      values = new Map(
        answered.flatMap(({ rows }) => rows.map((row) => [row.id, row])),
      );
      context.worked = values;
      context.render();
    } catch (error) {
      if (asked.stale()) return;
      // Nothing landed: the next draw asks again.
      tasks = undefined;
      context.onError(error);
    }
  }

  return {
    get values() {
      return values;
    },
    sync(ids, connected) {
      const changed =
        tasks !== context.tasks || properties !== context.properties;
      if (!connected || (!changed && ids.every((id) => covered.has(id)))) {
        return;
      }
      tasks = context.tasks;
      properties = context.properties;
      covered = new Set(ids);
      context.run(fetch(ids));
    },
    stale() {
      tasks = undefined;
    },
    close() {
      answers.drop();
      covered = new Set();
      tasks = undefined;
    },
  };
}
