import { z } from 'zod';

/*
 * The repositories a project's GitHub account can clone (epic #896, #1200):
 * its own and its organisations', as the identity's `gh` tells them.
 */

/** Most repositories the picker lists. */
export const MAX_GITHUB_REPOSITORIES = 500;

/** One repository the account can clone. */
export const GitHubRepository = z.object({
  /** `owner/name`. */
  fullName: z.string().max(300),
  /** What `git clone` gets. */
  url: z.url({ protocol: /^https$/ }).max(500),
  isPrivate: z.boolean(),
  /** When it was last pushed to; null for an empty repository. */
  pushedAt: z.iso.datetime().nullable(),
  description: z.string().max(300),
});
export type GitHubRepository = z.infer<typeof GitHubRepository>;

/**
 * How the list came out:
 * - `ok`: the repositories are listed (maybe none).
 * - `signed-out`: `gh` is not signed in as the identity's account: **Sign in as …**.
 * - `no-gh`: the GitHub CLI is not installed.
 * - `failed`: anything else (offline, a timeout), with its words.
 */
export const GitHubRepositoriesStatus = z.enum([
  'ok',
  'signed-out',
  'no-gh',
  'failed',
]);

export const GitHubRepositories = z.object({
  status: GitHubRepositoriesStatus,
  /** What to tell the user when the status is not `ok`. */
  message: z.string().max(2_000),
  /** For an `ok` list that is not the whole story: a cut-off, an organisation left out. */
  note: z.string().max(500),
  identityName: z.string().max(300),
  /** That identity's id, for **Sign in as …**. */
  identityId: z.string().max(100),
  /** The account the list is for, when `gh` said. */
  login: z.string().max(100).nullable(),
  /** Newest push first. */
  repositories: z.array(GitHubRepository).max(MAX_GITHUB_REPOSITORIES),
});
export type GitHubRepositories = z.infer<typeof GitHubRepositories>;
