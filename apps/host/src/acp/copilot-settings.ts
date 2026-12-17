import { chmod, lstat, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gitHubLogin } from '../github.ts';
import { gitHubOverlay } from '../identities/git-as.ts';
import { readSmall, withoutComments } from './settings-file.ts';

/**
 * How Copilot CLI is set up to reach its models, where it keeps that in a
 * file. It signs in to the user's GitHub account with `copilot login` and
 * keeps that login in the system keychain, so only starting it tells
 * whether it is signed in. It can also use models the user brings
 * (`providers.json` in its home folder, added with `/model`), which run on
 * the user's own keys rather than the Copilot subscription: a run checks
 * for those before it starts. The variables that do the same
 * (`COPILOT_PROVIDER_*`, a GitHub token) are left out of its environment.
 * Checked against Copilot CLI 1.0.124.
 *
 * Checked on 1.0.128 with a stand-in GitHub API (#1106): each home folder's
 * `config.json` lists its signed-in accounts and names the active one
 * (`lastLoggedInUser`), and the tokens are kept per `host:login`, in the
 * keychain or, with the setting `storeTokenPlaintext`, in that same file.
 * Ariadne reads the active login's name and nothing else from it.
 */

/** What to do to sign in, ending a sentence for the user. */
export const COPILOT_SIGN_IN =
  'run `copilot login` in a terminal and sign in with your GitHub account, then reply to try again.';

/** Copilot CLI's home folder: `COPILOT_HOME`, or `.copilot` in `home`. */
export function copilotHome(home: string, env?: NodeJS.ProcessEnv): string {
  return env?.['COPILOT_HOME'] || join(home, '.copilot');
}

/** Whether `value` is a list or object with anything in it. */
function filled(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return (
    typeof value === 'object' && value !== null && Object.keys(value).length > 0
  );
}

/** Whether a providers file's JSON names any provider or model. */
function hasEntries(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value as Record<string, unknown>).some(filled);
}

/**
 * Why the providers file stops a run, or undefined. A file Ariadne cannot
 * read stops it too: what it would make Copilot CLI use is not known.
 */
export function copilotProblemIn(
  text: string | undefined,
  name: string,
): string | undefined {
  if (!text?.trim()) return undefined;
  let providers: unknown;
  try {
    providers = JSON.parse(withoutComments(text)) as unknown;
  } catch {
    providers = undefined;
  }
  if (typeof providers !== 'object' || providers === null)
    return `Ariadne could not read ${name} to check which models Copilot CLI uses: fix the file or remove it, then reply to try again.`;
  if (!hasEntries(providers)) return undefined;
  return `Copilot CLI is set up with models you bring yourself (${name}), which use your own keys instead of your Copilot subscription: remove them with /model in \`copilot\`, then reply to try again.`;
}

/**
 * Why a run must not start with how Copilot CLI is set up, in words for
 * the user; undefined when it uses the user's Copilot subscription.
 */
export async function copilotSignInProblem(where: {
  home: string;
  env?: NodeJS.ProcessEnv | undefined;
}): Promise<string | undefined> {
  const folder = copilotHome(where.home, where.env);
  const login = where.env?.['ARIADNE_COPILOT_LOGIN'];
  if (login !== undefined) {
    if (!where.env?.['COPILOT_HOME'])
      return 'Missing Copilot folder. Check the account in Settings › Identities.';
    const problem = await githubProblem(
      folder,
      where.env['GH_CONFIG_DIR'],
      login,
    );
    if (problem) return problem;
  }
  const path = join(folder, 'providers.json');
  const name = where.env?.['COPILOT_HOME'] ? path : '~/.copilot/providers.json';
  if (!(await present(path))) return undefined;
  // A file that is there but cannot be read (too large, not a file, no
  // access, too slow) stops the run, as an unreadable one does.
  return copilotProblemIn((await readSmall(path)) ?? '{', name);
}

/** Whether anything is at `path`; only a missing one answers false. */
async function present(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

/** A GitHub login, as the name Copilot CLI lists for a signed-in account. */
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/**
 * The GitHub login Copilot CLI would use in its home folder, from
 * `lastLoggedInUser` in `config.json`: the name only. That file can hold
 * tokens too (a plain-text store), so only this one field is looked for,
 * in a bounded read, and nothing else in it is read or kept.
 */
export async function copilotAccount(
  home: string,
  env?: NodeJS.ProcessEnv,
): Promise<string | undefined> {
  const text = await readSmall(join(copilotHome(home, env), 'config.json'));
  const login =
    text &&
    /"lastLoggedInUser"\s*:\s*\{[^{}]{0,300}?"login"\s*:\s*"([^"\\]{1,40})"/.exec(
      text,
    )?.[1];
  return login && LOGIN.test(login) ? login : undefined;
}

/** When each identity's GitHub login last matched, to ride out an outage. */
const verified = new Map<string, number>();
const MAX_VERIFIED = 50;
const OUTAGE_GRACE_MS = 10 * 60_000;

/** Forget what was verified (tests). */
export function forgetVerifiedLogins(): void {
  verified.clear();
}

/** Check only the public account name. Copilot CLI asks gh for credentials itself. */
async function githubProblem(
  folder: string,
  ghFolder: string | undefined,
  login: string,
) {
  const fix = 'Sign in to GitHub in Settings › Identities, then try again.';
  if (!login || !ghFolder)
    return `This identity’s GitHub account is missing or changed. ${fix}`;
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 });
    if (!(await lstat(folder)).isDirectory()) throw new Error();
    if (process.platform !== 'win32') await chmod(folder, 0o700);
  } catch {
    return 'Could not open the private Copilot folder. Pick another Copilot account in Settings › Identities.';
  }
  // Copilot CLI 1.0.128 creates config.json even when signed out. Reserve
  // that path in these private homes so it cannot load or save a separate
  // login ahead of gh. Never read or replace an existing file.
  const config = join(folder, 'config.json');
  try {
    await mkdir(config, { recursive: true, mode: 0o700 });
    if (!(await lstat(config)).isDirectory()) throw new Error();
  } catch {
    return 'This Copilot folder may have its own sign-in. Pick another Copilot account in Settings › Identities.';
  }
  const key = `${ghFolder}\0${login.toLowerCase()}`;
  const known = verified.get(key);
  const signedIn = await gitHubLogin(folder, gitHubOverlay(ghFolder)).catch(
    () => undefined,
  );
  if (!signedIn) {
    // gh could not answer: offline or an outage. A sign-in checked a moment
    // ago still holds; otherwise say what is going on.
    if (known !== undefined && Date.now() - known < OUTAGE_GRACE_MS)
      return undefined;
    return `Could not verify the GitHub sign-in for @${login}. You may be offline, or signed out. ${fix}`;
  }
  if (signedIn.toLowerCase() !== login.toLowerCase())
    return `GitHub is signed in as @${signedIn}. This identity needs @${login}. ${fix}`;
  verified.delete(key);
  verified.set(key, Date.now());
  while (verified.size > MAX_VERIFIED) {
    const oldest = verified.keys().next().value;
    if (oldest === undefined) break;
    verified.delete(oldest);
  }
  return undefined;
}
