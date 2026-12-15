import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { agentRuns } from './schema.ts';

// Lives apart from schema.ts, which is at its size budget.
// drizzle.config.ts and `openDatabase` read every schema file.

/** Only while a run waits for its first turn. Keep large payloads out of run lists. */
export const queuedRunPictures = sqliteTable('queued_run_pictures', {
  runId: text('run_id')
    .primaryKey()
    .references(() => agentRuns.id, { onDelete: 'cascade' }),
  pictures: text('pictures').notNull(),
});
