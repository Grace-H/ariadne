import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Identities live apart from schema.ts, which is near its size budget.
// drizzle.config.ts and `openDatabase` read every schema file.

/**
 * Identities (`Identity`): who Ariadne works as in a project, and the
 * connection it uses for each tool that can have several. Names and
 * connection ids only, never a token. Which one is the default is kept in
 * `workspace_meta` (`identities.default`).
 */
export const identities = sqliteTable('identities', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  /** A connection of each tool (`ConnectionId`): its own, or an added one. */
  claude: text('claude').notNull(),
  codex: text('codex').notNull(),
  gemini: text('gemini').notNull(),
  copilot: text('copilot').notNull().default('copilot'),
  /**
   * Its Git author and GitHub account (`IdentityGit`), each null to keep
   * the computer's own. The GitHub sign-in itself stays where `gh` keeps
   * it, in a folder of the identity's own (`github/<id>`).
   */
  gitName: text('git_name'),
  gitEmail: text('git_email'),
  github: text('github'),
  /** The path of an SSH key file, never the key. */
  sshKey: text('ssh_key'),
  /** The browser profile its agents' tabs open in; null: Settings › Browser. */
  browserProfile: text('browser_profile'),
  /**
   * What its runs do when their plan runs out (`LimitPolicy`: wait, next or
   * ask) and the tools' order for `next`, as a JSON list of harnesses; null
   * is the default order.
   */
  limitPolicy: text('limit_policy').notNull().default('wait'),
  limitOrder: text('limit_order'),
  createdAt: text('created_at').notNull(),
});
