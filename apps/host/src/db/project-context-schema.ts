import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';
import { projects } from './projects-schema.ts';
import { agentRuns, pages } from './schema.ts';

// Apart from schema.ts, which is near its size budget. drizzle.config.ts
// and `openDatabase` read every schema file.

/**
 * What a project gives its chats and agent runs (epic #896), one row per
 * project that has any: the pages its instructions and memory are on, and
 * how they are sent, and its shared folder.
 */
export const projectContext = sqliteTable('project_context', {
  projectId: text('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  /**
   * Its Instructions page. It may be in the trash: the instructions are
   * then gone until it comes back or a new page is made.
   */
  instructionsPageId: text('instructions_page_id').references(() => pages.id, {
    onDelete: 'set null',
  }),
  /**
   * The user chose to use the repository's file only: the Instructions
   * page is not sent (#1074).
   */
  repositoryFileOnly: integer('repository_file_only', { mode: 'boolean' })
    .notNull()
    .default(false),
  /**
   * Its Memory page (#1075): what has been learned about the project. It
   * may be in the trash, as the Instructions page may.
   */
  memoryPageId: text('memory_page_id').references(() => pages.id, {
    onDelete: 'set null',
  }),
  /**
   * Whether chats and runs in the project also get the user's own Memory
   * page (**Use my Memory in this project**).
   */
  usePersonalMemory: integer('use_personal_memory', { mode: 'boolean' })
    .notNull()
    .default(true),
  /**
   * When the user last opened the Memory page (#1076): notes from agents
   * saved after it count as new. Null until the first time.
   */
  memorySeenAt: text('memory_seen_at'),
  /**
   * Its shared folder (#1181): a folder the user and every run in the
   * project read and write, as an absolute path. Null when it has none;
   * the folder itself may have gone since.
   */
  sharedFolder: text('shared_folder'),
  /**
   * When the user last opened the shared files list (#1182): files added
   * after it count as new. Null until the first time.
   */
  sharedSeenAt: text('shared_seen_at'),
  /** **Search inside shared files**: the folder's text is read for search. */
  sharedSearch: integer('shared_search', { mode: 'boolean' })
    .notNull()
    .default(true),
});

/**
 * Notes agents saved to a project's Memory page with `remember` (#1076),
 * so a run can show, undo and edit its own, and the Memory tile can count
 * new ones. The page holds the note itself; this row finds its line.
 */
export const agentNotes = sqliteTable(
  'agent_notes',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The run that saved it; null for the user's own agents. */
    runId: text('run_id').references(() => agentRuns.id, {
      onDelete: 'set null',
    }),
    /** The note as its line reads, after any Edit. */
    text: text('text').notNull(),
    createdAt: text('created_at').notNull(),
    /** When Undo took it off the page; null while it is on it. */
    removedAt: text('removed_at'),
  },
  (table) => [
    index('agent_notes_project').on(table.projectId, table.createdAt),
    index('agent_notes_run').on(table.runId),
  ],
);

/**
 * Whether a project's chats follow a repository's own instruction files
 * (AGENTS.md, CLAUDE.md), once the user answered (#1074). A repository
 * with no row is asked about, and not followed meanwhile.
 */
export const projectRepositories = sqliteTable(
  'project_repositories',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The repository's top folder, as `RepositoryInstructions.root`. */
    root: text('root').notNull(),
    follow: integer('follow', { mode: 'boolean' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.root] })],
);

/**
 * Where a queued run's new branch starts in a repository (#1080): `default`
 * (the default branch) or `current` (the branch checked out). A repository
 * with no row starts from its default branch.
 */
export const repositoryBranchStarts = sqliteTable(
  'repository_branch_starts',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The repository's top folder, as `RepositoryState.root`. */
    root: text('root').notNull(),
    start: text('start', { enum: ['default', 'current'] }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.root] })],
);

/**
 * How a repository's copies are set up (#1081): the command run in the
 * clone and in each new copy of a queued run, and the ignored files copied
 * into those copies (a JSON list of paths from the repository's top folder).
 * A repository with no row has no command and copies nothing.
 */
export const repositorySetups = sqliteTable(
  'repository_setups',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The repository's top folder, as `RepositoryState.root`. */
    root: text('root').notNull(),
    command: text('command'),
    copy: text('copy', { mode: 'json' }).$type<string[]>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.root] })],
);

/**
 * How the setup command last ended in a repository of a project (#1083),
 * whether a clone, **Run setup** or a run's copy ran it. One row for each
 * repository: **Ready to work** says when the last one failed.
 */
export const repositorySetupResults = sqliteTable(
  'repository_setup_results',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** The repository's top folder, as `RepositoryState.root`. */
    root: text('root').notNull(),
    command: text('command').notNull(),
    ok: integer('ok', { mode: 'boolean' }).notNull(),
    /** The end of what the command printed. */
    output: text('output').notNull(),
    at: text('at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.root] })],
);

/**
 * Clones under way and those Ariadne stopped in the middle (#1202), one row
 * each, so the next start can remove what a stopped clone wrote and say so.
 * A clone that ends any other way has no row.
 */
export const repositoryClones = sqliteTable('repository_clones', {
  id: text('id').primaryKey(),
  /** The `RepositoryClone` as last saved, as JSON. */
  record: text('record').notNull(),
  /**
   * The folder Git writes into while the clone works; null once it was
   * moved to its place, or when the clone was stopped and cleaned up.
   */
  staging: text('staging'),
  /** Whether to run the repository's setup after it is linked. */
  setup: integer('setup', { mode: 'boolean' }).notNull().default(false),
});
