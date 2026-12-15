import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listGitHubRepositories } from './github-list.ts';

const AS = {
  overlay: {},
  github: null,
  identityId: 'id-1',
  identityName: 'Work',
};

const scratch = mkdtempSync(join(tmpdir(), 'ariadne-ghlist-'));
const bin = join(scratch, 'bin');
let path: string | undefined;

/** A stand-in `gh` whose answers come from this script's body. */
function stubGh(body: string): void {
  const gh = join(bin, 'gh');
  writeFileSync(gh, `#!/bin/sh\n${body}\n`);
  chmodSync(gh, 0o755);
}

const repo = (
  nameWithOwner: string,
  pushedAt: string,
  isPrivate = false,
  description: string | null = null,
) => ({
  nameWithOwner,
  url: `https://github.com/${nameWithOwner}`,
  isPrivate,
  pushedAt,
  description,
});

/** One line of the stand-in's `case`: prints `list` as `gh repo list` would. */
const prints = (pattern: string, list: unknown) =>
  `  ${pattern}) echo '${JSON.stringify(list)}';;`;

beforeAll(() => {
  mkdirSync(bin);
  path = process.env['PATH'];
  process.env['PATH'] = `${bin}${delimiter}${path ?? ''}`;
});
afterAll(() => {
  process.env['PATH'] = path;
  rmSync(scratch, { recursive: true, force: true });
});

// The stand-in `gh` is a shell script, which Windows cannot run.
describe.skipIf(process.platform === 'win32')('listGitHubRepositories', () => {
  it('lists the account and its organisations, newest push first', async () => {
    stubGh(`case "$*" in
  "api user --jq .login") echo me;;
  "api user/orgs"*) echo acme;;
${prints('"repo list me"*', [
  repo('me/old', '2026-01-01T00:00:00Z'),
  repo('me/secret', '2026-11-01T00:00:00Z', true, 'A secret'),
])}
${prints('"repo list acme"*', [
  repo('acme/game', '2026-12-01T00:00:00Z'),
  repo('acme/empty', '0001-01-01T00:00:00Z'),
])}
  *) echo "unexpected $*" >&2; exit 1;;
esac`);
    const list = await listGitHubRepositories(AS);
    expect(list.status).toBe('ok');
    expect(list.login).toBe('me');
    expect(list.repositories.map((r) => r.fullName)).toEqual([
      'acme/game',
      'me/secret',
      'me/old',
      'acme/empty',
    ]);
    expect(list.repositories[1]).toMatchObject({
      isPrivate: true,
      description: 'A secret',
    });
    expect(list.repositories[3]?.pushedAt).toBeNull();
  });

  it('keeps the account’s list when an organisation fails', async () => {
    stubGh(`case "$*" in
  "api user --jq .login") echo me;;
  "api user/orgs"*) echo acme;;
${prints('"repo list me"*', [repo('me/a', '2026-01-01T00:00:00Z')])}
  *) echo "nope" >&2; exit 1;;
esac`);
    const list = await listGitHubRepositories(AS);
    expect(list.status).toBe('ok');
    expect(list.repositories.map((r) => r.fullName)).toEqual(['me/a']);
    expect(list.note).toBe('Could not list acme.');
  });

  it('says signed out when gh is not signed in', async () => {
    stubGh(
      `echo 'To get started with GitHub CLI, please run:  gh auth login' >&2; exit 4`,
    );
    const list = await listGitHubRepositories({ ...AS, github: 'work' });
    expect(list.status).toBe('signed-out');
    expect(list.message).toContain('Sign in as work');
    expect(list.repositories).toEqual([]);
  });

  it('says signed out when gh is signed in as someone else', async () => {
    stubGh('echo me');
    const list = await listGitHubRepositories({ ...AS, github: 'work' });
    expect(list.status).toBe('signed-out');
    expect(list.message).toBe(
      'GitHub is signed in as me, not work. Sign in as work in Settings › Identities.',
    );
    expect(list.login).toBe('me');
  });

  it('says what failed when GitHub can’t be reached', async () => {
    stubGh(`case "$*" in
  "api user --jq .login") echo me;;
  "api user/orgs"*) echo "";;
  *) echo "dial tcp: lookup api.github.com: no such host" >&2; exit 1;;
esac`);
    const list = await listGitHubRepositories(AS);
    expect(list.status).toBe('failed');
    expect(list.message).toContain('no such host');
  });
});
