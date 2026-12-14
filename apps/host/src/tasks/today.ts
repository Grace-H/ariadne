import {
  localDay,
  TaskActivityChange,
  todayLists,
  type Task,
  type TaskToday,
  type TodayLists,
} from '@ariadne/contracts';
import { and, asc, eq, gte, inArray, isNotNull, lt, ne, or } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { taskActivity, taskPlans } from '../db/task-activity-schema.ts';
import { tasks } from '../db/schema.ts';
import { loadTasks } from './store/load.ts';
import { requireTask } from './store/queries.ts';
import type { TaskRow, Tx } from './store/rows.ts';

/**
 * Today: the tasks the user chose to do on a day, in their order (see
 * `task-today.ts` in contracts). Choosing a task changes none of its
 * fields, so it neither counts as a change in its activity nor moves its
 * last-changed time.
 */
export class TodayList {
  #db: WorkspaceDb;
  /** Tells listeners the tasks changed. */
  #changed: (origin: unknown) => void;

  constructor(db: WorkspaceDb, changed: (origin: unknown) => void) {
    this.#db = db;
    this.#changed = changed;
  }

  /** Only the chosen day, including tasks since kept or cleared. */
  dayPlan(day: string) {
    const rows = this.#db
      .select({
        id: tasks.id,
        number: tasks.number,
        title: tasks.title,
        doneAt: tasks.doneAt,
        saved: taskPlans.position,
        current: tasks.todayPosition,
      })
      .from(tasks)
      .leftJoin(
        taskPlans,
        and(eq(taskPlans.taskId, tasks.id), eq(taskPlans.day, day)),
      )
      .where(or(eq(tasks.todayOn, day), isNotNull(taskPlans.position)))
      .all();
    if (!rows.length) return [];
    const position = (r: (typeof rows)[number]) => r.saved ?? r.current ?? 0;
    rows.sort((a, b) => position(a) - position(b) || a.number - b.number);
    const finished = finishedThatDay(
      this.#db,
      day,
      rows.map((row) => row.id),
    );
    return rows.map(({ id, number, title, doneAt }) => ({
      id,
      key: 'T-' + number,
      title,
      done:
        finished.get(id) ??
        (doneAt !== null && localDay(new Date(doneAt)) === day),
    }));
  }

  /** What Today lists on `today`, a day as `YYYY-MM-DD`. */
  lists(today: string = localDay()): TodayLists {
    // Done ones from earlier days are never listed, so never loaded.
    const rows = this.#db
      .select()
      .from(tasks)
      .where(
        or(
          gte(tasks.todayOn, today),
          and(isNotNull(tasks.todayOn), ne(tasks.status, 'done')),
        ),
      )
      .all();
    return todayLists(loadTasks(this.#db, rows), today);
  }

  /**
   * Puts tasks `ids` in Today for `day`, in that order, at `index` among the
   * tasks already chosen for it (the end when left out). Returns the tasks
   * that changed.
   */
  plan(
    ids: readonly string[],
    { day, index }: { day: string; index?: number | undefined },
    origin?: unknown,
  ): Task[] {
    const wanted = new Set(ids);
    return this.#write(origin, (tx) => {
      for (const id of ids) remember(tx, requireTask(tx, id), day);
      const there = tx
        .select()
        .from(tasks)
        .where(gte(tasks.todayOn, day))
        .orderBy(asc(tasks.todayPosition), asc(tasks.number))
        .all();
      const byId = new Map(there.map((row) => [row.id, row]));
      const order = there.map((row) => row.id).filter((id) => !wanted.has(id));
      order.splice(Math.min(index ?? order.length, order.length), 0, ...ids);
      // Numbered afresh each time: the list is short, and an undo keeps
      // the places it took back (`task-undo.ts`).
      return order.filter((id, position) => {
        const row = byId.get(id);
        const kept = !wanted.has(id) && row?.todayOn;
        const today = { day: kept || day, position };
        if (row?.todayOn === today.day && row.todayPosition === position)
          return false;
        setToday(tx, id, today);
        return true;
      });
    });
  }

  /** Takes tasks `ids` out of Today. Returns the tasks that changed. */
  leave(ids: readonly string[], origin?: unknown, day = localDay()): Task[] {
    return this.#write(origin, (tx) => {
      const left = tx
        .select()
        .from(tasks)
        .where(and(inArray(tasks.id, [...ids]), isNotNull(tasks.todayOn)))
        .all();
      for (const row of left) {
        remember(tx, row, day);
        setToday(tx, row.id, null);
      }
      return left.map((row) => row.id);
    });
  }

  /**
   * Puts tasks back where they were in Today, for undo: out of it, or at
   * their old place among the tasks there now (the others were numbered
   * afresh since, so a stored position alone could tie). Earlier places go
   * first, so each lands where it stood.
   */
  restore(
    places: readonly { id: string; today: TaskToday | null }[],
    origin?: unknown,
  ): void {
    const out = places.filter((p) => p.today === null).map((p) => p.id);
    if (out.length > 0) this.leave(out, origin);
    const back = places.flatMap(({ id, today }) =>
      today ? [{ id, today }] : [],
    );
    back.sort((a, b) => a.today.position - b.today.position);
    for (const { id, today } of back)
      this.plan([id], { day: today.day, index: today.position }, origin);
  }

  /** Runs `write`, which returns the ids it changed, and tells listeners. */
  #write(origin: unknown, write: (tx: Tx) => string[]): Task[] {
    const changed = this.#db.transaction((tx) => {
      const ids = write(tx);
      if (ids.length === 0) return [];
      const rows = tx
        .select()
        .from(tasks)
        .where(inArray(tasks.id, ids))
        .orderBy(asc(tasks.number))
        .all();
      return loadTasks(tx, rows);
    });
    if (changed.length > 0) this.#changed(origin);
    return changed;
  }
}

function setToday(tx: Tx, id: string, today: TaskToday | null): void {
  const set: Pick<TaskRow, 'todayOn' | 'todayPosition'> = {
    todayOn: today?.day ?? null,
    todayPosition: today?.position ?? null,
  };
  tx.update(tasks).set(set).where(eq(tasks.id, id)).run();
}

/** Same-day edits replace the plan. Only displacing an older place saves it. */
function remember(tx: Tx, row: TaskRow, day: string): void {
  if (!row.todayOn || row.todayOn >= day) return;
  tx.insert(taskPlans)
    .values({
      day: row.todayOn,
      taskId: row.id,
      position: row.todayPosition ?? 0,
    })
    .onConflictDoNothing()
    .run();
}

/** Reopening a task later clears doneAt. Its last status change that local
 * day still tells us whether it was finished, even across a clock change. */
function finishedThatDay(
  db: WorkspaceDb,
  day: string,
  ids: string[],
): Map<string, boolean> {
  const start = new Date(day + 'T00:00:00');
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const rows = db
    .select({ id: taskActivity.taskId, changes: taskActivity.changes })
    .from(taskActivity)
    .where(
      and(
        inArray(taskActivity.taskId, ids),
        gte(taskActivity.at, start.toISOString()),
        lt(taskActivity.at, end.toISOString()),
      ),
    )
    .orderBy(asc(taskActivity.id))
    .all();
  const finished = new Map<string, boolean>();
  for (const row of rows) {
    if (!Array.isArray(row.changes)) continue;
    for (const value of row.changes) {
      const change = TaskActivityChange.safeParse(value);
      if (change.success && change.data.field === 'status')
        finished.set(row.id, change.data.to === 'done');
    }
  }
  return finished;
}
