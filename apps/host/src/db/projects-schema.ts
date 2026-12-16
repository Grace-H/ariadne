import type { ProjectStatus } from '@ariadne/contracts';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/*
 * The projects table. `schema.ts` exports it with the rest; the chat's
 * tables (`chat-schema.ts`) point at it from here, since `schema.ts` exports
 * those too.
 */

/** Games and products that group pages and tasks. */
export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  goal: text('goal').notNull().default(''),
  status: text('status').$type<ProjectStatus>(),
  statusId: integer('status_id'),
  icon: text('icon').notNull().default(''),
  /** The rail tile's colour (`LabelColor`); null for one from the name. */
  color: text('color'),
  pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
  position: integer('position').notNull(),
  /** The AI panel's and chat's starting provider and model; null for none. */
  aiProvider: text('ai_provider'),
  aiModel: text('ai_model'),
  /** Its identity (`identities`); null for the default one. */
  identityId: text('identity_id'),
  /** Whether its runs may go to the cloud (`Project.cloudRuns`). */
  cloudRuns: integer('cloud_runs', { mode: 'boolean' })
    .notNull()
    .default(false),
  /** Whether its Codex runs may go to Codex Cloud (`Project.codexCloudRuns`). */
  codexCloudRuns: integer('codex_cloud_runs', { mode: 'boolean' })
    .notNull()
    .default(false),
  /**
   * What its new runs begin with, as JSON (`Project.runDefaults`); null for
   * none.
   */
  runDefaults: text('run_defaults'),
  /** The tool bar's view order as a JSON array (`Project.sidebar.views`). */
  sidebarViews: text('sidebar_views').notNull().default('[]'),
  /**
   * The sidebar's parts as a JSON array (`Project.sidebar.parts`); null for a
   * project that never chose any, which has Favourites and Pages.
   */
  sidebarParts: text('sidebar_parts'),
  /** Words under the tool bar's icons (`Project.sidebar.tiles`). */
  sidebarTiles: integer('sidebar_tiles', { mode: 'boolean' })
    .notNull()
    .default(false),
  /** The sidebar's width in pixels (`Project.sidebar.width`); null for the usual one. */
  sidebarWidth: integer('sidebar_width'),
  /**
   * When it was archived (`Project.archivedAt`): out of the rail, project
   * lists and search, its pages and tasks kept. Null while in use.
   */
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const projectUpdates = sqliteTable(
  'project_updates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    status: text('status').$type<ProjectStatus>().notNull(),
    note: text('note'),
    actor: text('actor').notNull(),
    at: text('at').notNull(),
  },
  (t) => [index('project_updates_time').on(t.projectId, t.at, t.id)],
);
