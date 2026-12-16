import { ArchiveAfter } from '@ariadne/contracts';
import { and, eq, sql } from 'drizzle-orm';
import type { WorkspaceDb } from '../db/index.ts';
import { tasks, workspaceMeta } from '../db/schema.ts';

const key = 'tasks.archiveAfter';
const delay = { week: '+7 days', month: '+1 month', quarter: '+3 months' };

export class TaskArchive {
  #db: WorkspaceDb;
  #changed: (origin: unknown) => void;

  constructor(db: WorkspaceDb, changed: (origin: unknown) => void) {
    this.#db = db;
    this.#changed = changed;
  }

  after(): ArchiveAfter {
    const row = this.#db
      .select()
      .from(workspaceMeta)
      .where(eq(workspaceMeta.key, key))
      .get();
    return ArchiveAfter.safeParse(row?.value).data ?? 'month';
  }

  setAfter(value: ArchiveAfter, at: Date): void {
    this.#db
      .insert(workspaceMeta)
      .values({ key, value })
      .onConflictDoUpdate({ target: workspaceMeta.key, set: { value } })
      .run();
    this.run(at);
  }

  run(at: Date): void {
    const after = this.after();
    if (after === 'never') return;
    // Count calendar months from completion, clamping Jan 31 to February's last day.
    const due = sql`strftime('%Y-%m-%dT%H:%M:%fZ', ${tasks.doneAt}, ${delay[after]}, 'floor') <= ${at.toISOString()}`;
    const result = this.#db
      .update(tasks)
      .set({ archiveState: 'archived' })
      .where(
        and(eq(tasks.status, 'done'), eq(tasks.archiveState, 'active'), due),
      )
      .run();
    if (result.changes) this.#changed(undefined);
  }

  /** Keep the original completion date. Reopening starts a new cycle. */
  restore(id: string, origin?: unknown): boolean {
    const result = this.#db
      .update(tasks)
      .set({ archiveState: 'restored' })
      .where(and(eq(tasks.id, id), eq(tasks.archiveState, 'archived')))
      .run();
    if (result.changes) this.#changed(origin);
    return result.changes > 0;
  }

  /** Undo a restore only while the task is still done. */
  rearchive(id: string, origin: unknown): void {
    const result = this.#db
      .update(tasks)
      .set({ archiveState: 'archived' })
      .where(and(eq(tasks.id, id), eq(tasks.status, 'done')))
      .run();
    if (result.changes) this.#changed(origin);
  }

  start(now: () => Date): () => void {
    const check = () => {
      try {
        this.run(now());
      } catch (error) {
        console.error('[host] Could not archive done tasks', error);
      }
    };
    check();
    const timer = setInterval(check, 3600000);
    timer.unref();
    return () => clearInterval(timer);
  }
}
