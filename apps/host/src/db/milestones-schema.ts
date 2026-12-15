import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects } from './projects-schema.ts';

/**
 * Points a project works towards, open without `completedAt`; the target
 * day is `YYYY-MM-DD`. They go with their project.
 */
export const milestones = sqliteTable(
  'milestones',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    targetDate: text('target_date').notNull(),
    completedAt: text('completed_at'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('milestones_project').on(table.projectId)],
);
