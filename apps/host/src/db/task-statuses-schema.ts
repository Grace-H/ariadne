import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects } from './projects-schema.ts';

/**
 * The statuses a project set for its tasks (`task-statuses.ts` in
 * contracts). A project with none has the built-in To do, Doing and Done.
 * They go with their project; `position` orders them within their kind.
 */
export const taskStatuses = sqliteTable(
  'task_statuses',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull(),
    kind: text('kind', {
      enum: ['backlog', 'unstarted', 'started', 'completed', 'canceled'],
    }).notNull(),
    position: integer('position').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('task_statuses_project').on(table.projectId)],
);
