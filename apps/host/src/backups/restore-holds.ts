import type { LastRestore } from '@ariadne/contracts';
import Database from 'better-sqlite3';
import { and, eq, isNotNull, lte, notInArray, or } from 'drizzle-orm';
import { join } from 'node:path';
import { z } from 'zod';
import type { WorkspaceDb } from '../db/index.ts';
import { mailScheduled } from '../db/mail-schema.ts';
import { runSchedules } from '../db/schedules-schema.ts';
import { workspaceMeta } from '../db/schema.ts';

/**
 * A restored backup brings back scheduled mail and schedules as they were
 * when it was made, so mail that went out since, and runs that started
 * since, would go again (#1390). The restore notes itself in the restored
 * workspace (`markRestore`), and the first start on it, once migrated,
 * holds what was due by then, and mail the replaced workspace no longer
 * had (sent or taken off the schedule since the backup), until the user
 * looks (`holdRestoredWork`). Mail waits as not sent, with Send now, Edit
 * and Cancel; a schedule is paused, with Resume.
 */

/**
 * `workspace_meta` key: JSON `LastRestore`, the last restore this workspace
 * came from. `held` is null until the start after it held the work.
 */
const RESTORE_KEY = 'backups.lastRestore';

/** What a held scheduled mail says in Mail's Scheduled list. */
export const RESTORED_MAIL =
  'A backup was restored after this was due, or after it went out. Look in Sent, then Send now, Edit or Cancel.';

/** What a held schedule says in Schedules (after "Last time it could not start:"). */
export const RESTORED_SCHEDULE =
  'it was due when a backup was restored, so it is paused until you look. Resume to start it at its next time.';

const Stored = z.object({
  name: z.string().nullable(),
  at: z.iso.datetime(),
  setAside: z.string().nullable(),
  held: z
    .object({
      mail: z.number().int().nonnegative(),
      schedules: z.number().int().nonnegative(),
    })
    .nullable(),
});

/** The backup's name, noted in the staged copy while it is staged. */
const NAME_KEY = 'backups.restoringName';

/**
 * Notes in a staged copy which backup it is, for the status after the
 * restart. Throws when the copy cannot be written.
 */
export function noteRestoreName(stagedPath: string, name: string): void {
  const staged = new Database(stagedPath, { fileMustExist: true });
  try {
    staged
      .prepare(
        'INSERT INTO workspace_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      )
      .run(NAME_KEY, name);
  } finally {
    staged.close();
  }
}

/**
 * Marks a staged copy, just before it is swapped in at `now`, as restored:
 * the work it brings back waits for the user at the next open. `setAside`
 * is the name of the copy the replaced workspace goes to, if there is one.
 * Throws when the copy cannot be written: a restore that could repeat
 * deliveries must not be swapped in.
 */
export function markRestore(
  stagedPath: string,
  now: Date,
  setAside: string | null,
): void {
  const staged = new Database(stagedPath, { fileMustExist: true });
  try {
    const read = staged
      .prepare('SELECT value FROM workspace_meta WHERE key = ?')
      .pluck();
    // A start that crashed after marking already took the name.
    const name = read.get(NAME_KEY) ?? earlierName(read.get(RESTORE_KEY));
    const marker: z.infer<typeof Stored> = {
      name: typeof name === 'string' ? name : null,
      at: now.toISOString(),
      setAside,
      held: null,
    };
    staged.transaction(() => {
      staged.prepare('DELETE FROM workspace_meta WHERE key = ?').run(NAME_KEY);
      staged
        .prepare(
          'INSERT INTO workspace_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        )
        .run(RESTORE_KEY, JSON.stringify(marker));
    })();
  } finally {
    staged.close();
  }
}

/** The backup name in a marker an earlier, interrupted start wrote. */
function earlierName(json: unknown): string | null {
  if (typeof json !== 'string') return null;
  try {
    return Stored.parse(JSON.parse(json)).name;
  } catch {
    return null;
  }
}

/** The last restore this workspace came from, for the Backups status. */
export function lastRestore(db: WorkspaceDb): LastRestore | null {
  const stored = read(db);
  if (!stored) return null;
  return {
    name: stored.name,
    at: stored.at,
    heldMail: stored.held?.mail ?? 0,
    heldSchedules: stored.held?.schedules ?? 0,
  };
}

/**
 * Holds what a restore brought back that could repeat an outside action,
 * once, at the first open after the restore: scheduled mail due by the
 * restore, or gone from the replaced workspace, stops waiting to go out;
 * schedules due by the restore are paused. Items not yet due keep their
 * time. Call after migrating and before anything that sends or starts runs.
 * `setAsideFolder` is where the restore kept the replaced workspace. Never
 * throws: should holding fail, it logs why and the next start tries again.
 */
export function holdRestoredWork(
  db: WorkspaceDb,
  setAsideFolder: string,
): void {
  const stored = read(db);
  if (stored?.held !== null) return;
  try {
    const gone =
      stored.setAside === null
        ? new Set<string>()
        : scheduledIn(join(setAsideFolder, stored.setAside));
    db.transaction((tx) => {
      const mailDue = and(
        isNotNull(mailScheduled.nextTry),
        lte(mailScheduled.nextTry, stored.at),
      );
      const mail = tx
        .update(mailScheduled)
        .set({ state: 'failed', nextTry: null, error: RESTORED_MAIL })
        .where(
          gone === undefined
            ? mailDue
            : or(
                mailDue,
                and(
                  isNotNull(mailScheduled.nextTry),
                  // With none left, every row the backup has is gone.
                  gone.size === 0
                    ? undefined
                    : notInArray(mailScheduled.id, [...gone]),
                ),
              ),
        )
        .run().changes;
      const schedules = tx
        .update(runSchedules)
        .set({ paused: true, nextRunAt: null, problem: RESTORED_SCHEDULE })
        .where(
          and(
            eq(runSchedules.paused, false),
            lte(runSchedules.nextRunAt, stored.at),
          ),
        )
        .run().changes;
      write(tx, { ...stored, held: { mail, schedules } });
    });
  } catch (error) {
    console.warn('[backups] could not hold the restored work', error);
  }
}

/**
 * The ids of the scheduled mail in the workspace at `path`, read without
 * changing it; undefined when it cannot be read, so nothing counts as gone.
 */
function scheduledIn(path: string): Set<string> | undefined {
  try {
    const sqlite = new Database(path, { readonly: true, fileMustExist: true });
    try {
      return new Set(
        sqlite
          .prepare('SELECT id FROM mail_scheduled')
          .pluck()
          .all()
          .filter((id): id is string => typeof id === 'string'),
      );
    } finally {
      sqlite.close();
    }
  } catch (error) {
    console.warn('[backups] could not read the replaced workspace', error);
    return undefined;
  }
}

function read(db: WorkspaceDb): z.infer<typeof Stored> | undefined {
  const row = db
    .select({ value: workspaceMeta.value })
    .from(workspaceMeta)
    .where(eq(workspaceMeta.key, RESTORE_KEY))
    .get();
  if (!row) return undefined;
  try {
    return Stored.parse(JSON.parse(row.value));
  } catch {
    // Written by this module; a broken one is no restore to hold.
    return undefined;
  }
}

function write(
  db: Pick<WorkspaceDb, 'insert'>,
  value: z.infer<typeof Stored>,
): void {
  const json = JSON.stringify(value);
  db.insert(workspaceMeta)
    .values({ key: RESTORE_KEY, value: json })
    .onConflictDoUpdate({ target: workspaceMeta.key, set: { value: json } })
    .run();
}
