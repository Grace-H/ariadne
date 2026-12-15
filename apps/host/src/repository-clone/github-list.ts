import {
  MAX_GITHUB_REPOSITORIES,
  GitHubRepository,
  type GitHubRepositories,
} from '@ariadne/contracts';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import type { Env } from '../ai/sign-in-folder.ts';
import { GitError, MISSING, run, SEARCH_TIMEOUT_MS } from '../git.ts';
import { gitHubLogin } from '../github.ts';

/** Most organisations whose repositories are listed. */
const MAX_ORGANISATIONS = 20;
/** Most repositories asked of one account. */
const PER_ACCOUNT = 100;

/** What `gh repo list --json …` prints for one repository. */
const Listed = z.array(
  z.object({
    nameWithOwner: z.string().max(300),
    url: z.string().max(500),
    isPrivate: z.boolean(),
    pushedAt: z.string().nullable(),
    description: z.string().nullable(),
  }),
);

/** Who the list is for and as whom `gh` runs. */
export interface GitHubListAs {
  /** The identity's `gh` environment. */
  overlay: Env;
  /** The GitHub account the identity names; null when it names none. */
  github: string | null;
  identityId: string;
  identityName: string;
}

/**
 * The repositories of the GitHub account `gh` is signed in as (and of its
 * organisations), through `gh repo list`, newest push first. Never throws:
 * a missing or signed-out `gh` and an offline computer come back as a
 * status with words, so the picker says what is going on.
 */
export async function listGitHubRepositories(
  as: GitHubListAs,
): Promise<GitHubRepositories> {
  const base = {
    identityId: as.identityId,
    identityName: as.identityName,
    note: '',
    repositories: [],
  };
  const stop = (
    status: 'signed-out' | 'no-gh' | 'failed',
    message: string,
    login: string | null = null,
  ): GitHubRepositories => ({ ...base, status, message, login });
  const cwd = tmpdir();
  let login: string;
  try {
    login = await gitHubLogin(cwd, as.overlay);
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    if (said === MISSING.gh)
      return stop(
        'no-gh',
        'Listing GitHub repositories needs the GitHub CLI (`gh`). Install it, or type the repository’s address.',
      );
    return /\b401\b|auth login|not logged in/i.test(said)
      ? stop('signed-out', signedOut(as))
      : stop('failed', `Could not ask GitHub: ${said}`);
  }
  if (as.github !== null && login.toLowerCase() !== as.github.toLowerCase())
    return stop(
      'signed-out',
      `GitHub is signed in as ${login}, not ${as.github}. Sign in as ${as.github} in Settings › Identities.`,
      login,
    );
  const ask = (owner: string) =>
    run(
      'gh',
      [
        'repo',
        'list',
        owner,
        '--limit',
        String(PER_ACCOUNT),
        '--json',
        'nameWithOwner,url,isPrivate,pushedAt,description',
      ],
      cwd,
      { timeout: SEARCH_TIMEOUT_MS, overlay: as.overlay },
    );
  try {
    const [own, organisations] = await Promise.all([
      ask(login),
      organisationsOf(cwd, as.overlay),
    ]);
    // An organisation that can't be listed is left out, not the whole list.
    const left: string[] = [];
    if (organisations === undefined) left.push('your organisations');
    const more = await Promise.all(
      (organisations ?? []).map((org) =>
        ask(org).catch(() => {
          left.push(org);
          return '[]';
        }),
      ),
    );
    const found = new Map<string, GitHubRepository>();
    for (const out of [own, ...more])
      for (const repository of readList(out)) {
        found.set(repository.fullName.toLowerCase(), repository);
      }
    const sorted = [...found.values()].sort((a, b) =>
      (b.pushedAt ?? '').localeCompare(a.pushedAt ?? ''),
    );
    const repositories = sorted.slice(0, MAX_GITHUB_REPOSITORIES);
    const note = noteFor(
      left,
      [own, ...more],
      sorted.length > repositories.length,
    );
    return {
      ...base,
      status: 'ok',
      message: '',
      note,
      login,
      repositories,
    };
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    return /\b401\b|auth login|not logged in/i.test(said)
      ? stop('signed-out', signedOut(as), login)
      : stop('failed', `Could not list the repositories: ${said}`, login);
  }
}

/** What an `ok` list leaves out: organisations that failed, accounts cut at the limit. */
function noteFor(left: string[], answers: string[], cut: boolean): string {
  const full =
    cut || answers.some((out) => readList(out).length >= PER_ACCOUNT);
  return [
    left.length > 0 ? `Could not list ${left.join(', ')}.` : '',
    full
      ? `Only the newest ${PER_ACCOUNT} of an account are listed: type the address of an older one.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function signedOut(as: GitHubListAs): string {
  return as.github === null
    ? `GitHub is not signed in for ${as.identityName}. Sign in in Settings › Identities.`
    : `GitHub is not signed in as ${as.github}. Sign in as ${as.github} in Settings › Identities.`;
}

/** The logins of the organisations the account belongs to; none if `gh` can't say. */
async function organisationsOf(
  cwd: string,
  overlay: Env,
): Promise<string[] | undefined> {
  try {
    const out = await run(
      'gh',
      ['api', 'user/orgs?per_page=100', '--jq', '.[].login'],
      cwd,
      { timeout: SEARCH_TIMEOUT_MS, overlay },
    );
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(line))
      .slice(0, MAX_ORGANISATIONS);
  } catch (error) {
    // Signed out is told by the account's own list; an error here is only
    // missing organisations.
    if (error instanceof GitError) return undefined;
    throw error;
  }
}

/** The repositories in one `gh repo list` answer; none if it isn't a list. */
function readList(out: string): GitHubRepository[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(out);
  } catch {
    return [];
  }
  const list = Listed.safeParse(parsed);
  if (!list.success) return [];
  const repositories: GitHubRepository[] = [];
  for (const each of list.data) {
    const pushed = Date.parse(each.pushedAt ?? '');
    const repository = GitHubRepository.safeParse({
      fullName: each.nameWithOwner,
      url: each.url,
      isPrivate: each.isPrivate,
      // GitHub says an empty repository was pushed in year 1.
      pushedAt:
        Number.isNaN(pushed) || pushed < Date.UTC(1990, 0, 1)
          ? null
          : new Date(pushed).toISOString(),
      description: (each.description ?? '').slice(0, 300),
    });
    if (repository.success) repositories.push(repository.data);
  }
  return repositories;
}
