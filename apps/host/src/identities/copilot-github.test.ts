import {
  identityConnection,
  onIdentity,
  type Identity,
} from '@ariadne/contracts';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  copilotSignInProblem,
  forgetVerifiedLogins,
} from '../acp/copilot-settings.ts';
import { openDatabase } from '../db/index.ts';
import { runEnvOf } from '../runs/run-env.ts';
import { openWorkspace } from '../workspace.ts';
import { gitAsOf } from './git-as.ts';

let data: string;
beforeEach(() => {
  forgetVerifiedLogins();
  data = mkdtempSync(join(tmpdir(), 'copilot-gh-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(data, { recursive: true, force: true });
});

it('defaults to GitHub once, keeping Personal and explicit picks on their own sign-ins', () => {
  const database = openDatabase(':memory:');
  try {
    const { identities } = openWorkspace(database.db, { dataFolder: data });
    const personal = identities.setup().defaultId;
    const work = identities
      .add('Work')
      .identities.find((one) => one.name === 'Work')!.id;
    for (const id of [personal, work])
      identities.update(id, { git: { github: 'ada' } });
    expect(identities.resolve(personal).connections.copilot).toBe('copilot');
    expect(identities.resolve(work).connections.copilot).toBe('github');
    identities.update(work, { git: { github: null } });
    expect(identities.resolve(work).connections.copilot).toBe('github');
    identities.update(work, { connections: { copilot: 'copilot' } });
    identities.update(work, { git: { github: 'office' } });
    expect(identities.resolve(work).connections.copilot).toBe('copilot');
  } finally {
    database.close();
  }
});

it.skipIf(process.platform === 'win32')(
  'checks each GitHub login before Copilot starts and refuses other logins',
  async () => {
    // A stand-in for gh answers only the public login query from its own folder.
    writeFileSync(
      join(data, 'gh'),
      `#!/bin/sh
[ "$*" = "api user --jq .login" ] || exit 1
cat "$GH_CONFIG_DIR/login"
`,
      { mode: 0o700 },
    );
    vi.stubEnv('PATH', data + delimiter + process.env['PATH']);
    const database = openDatabase(':memory:');
    try {
      const { identities, connections } = openWorkspace(database.db, {
        dataFolder: data,
      });
      function account(name: string) {
        const { id } = identities
          .add(name)
          .identities.find((one) => one.name === name)!;
        identities.update(id, { git: { github: name } });
        mkdirSync(join(data, 'github', id), { recursive: true });
        writeFileSync(join(data, 'github', id, 'login'), name.toUpperCase());
        return identities.resolve(id);
      }
      function route(identity: Identity) {
        const connection = identityConnection(identity, 'copilot');
        expect(onIdentity({ provider: 'copilot' }, identity)).toEqual({
          provider: 'copilot',
          connection,
        });
        const env = runEnvOf(connections, data, {
          connection,
          gitAs: JSON.stringify(gitAsOf(identity, false)),
        })!;
        expect(env['COPILOT_HOME']).toBe(join(data, 'copilot', identity.id));
        expect(env['GH_CONFIG_DIR']).toBe(join(data, 'github', identity.id));
        return copilotSignInProblem({ home: data, env });
      }
      const work = account('work');
      const other = account('other');
      expect(await Promise.all([route(work), route(other)])).toEqual([
        undefined,
        undefined,
      ]);
      const folder = join(data, 'copilot', work.id);
      expect(statSync(folder).mode & 0o777).toBe(0o700);
      const login = join(data, 'github', work.id, 'login');
      writeFileSync(login, 'other');
      expect(await route(work)).toContain('needs @work');
      forgetVerifiedLogins();
      // gh failing right after a good check (offline, an outage) still passes,
      // but a different login never does.
      writeFileSync(login, 'work');
      expect(await route(work)).toBeUndefined();
      rmSync(login);
      expect(await route(work)).toBeUndefined();
      forgetVerifiedLogins();
      expect(await route(work)).toContain('Could not verify');
      identities.update(work.id, { git: { github: 'other' } });
      expect(await route(work)).toContain('missing or changed');
      expect(await route(other)).toBeUndefined();
      const config = join(data, 'copilot', other.id, 'config.json');
      rmSync(config, { recursive: true });
      writeFileSync(config, '{}');
      expect(await route(other)).toContain('own sign-in');
    } finally {
      database.close();
    }
  },
);
