import {
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import { projects } from './projects-schema.ts';

/**
 * What a project approved a cloud agent's runs to be told besides the
 * prompt (`CloudSource`), one row per project and agent. `version` is
 * `CLOUD_CONTEXT_VERSION` when saved; a row of another version approves
 * nothing.
 */
export const cloudConsents = sqliteTable(
  'cloud_consents',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    harness: text('harness').notNull(),
    version: integer('version').notNull(),
    /** The approved sources, as a JSON array of `CloudSource`. */
    sources: text('sources').notNull(),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.harness] })],
);
