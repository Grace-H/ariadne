import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import { pages } from './schema.ts';

// Lives apart from schema.ts, which is at its size budget.
// drizzle.config.ts and `openDatabase` read every schema file.

/** One notice per page and local minute, retained while its chip exists. */
export const pageReminders = sqliteTable(
  'page_reminders',
  {
    pageId: text('page_id')
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' }),
    due: text('due').notNull(),
    taken: integer('taken', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.pageId, table.due] }),
    index('page_reminders_due').on(table.taken, table.due),
  ],
);
