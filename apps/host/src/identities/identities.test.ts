import { DEFAULT_LIMITS } from '@ariadne/contracts';
import type {
  ConnectionSetup,
  IdentitySetup,
  Project,
  RpcResponse,
} from '@ariadne/contracts';
import { NO_GIT } from '@ariadne/contracts';
import Database from 'better-sqlite3';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { agentRuns, projects } from '../db/schema.ts';
import { startHost, type RunningHost } from '../server.ts';
import { connectClient, result } from '../test-client.ts';
import { createHostToken } from '../token.ts';
import { gitHubFolder } from './git-as.ts';
import { IdentityStore } from './store.ts';

const TOKEN = createHostToken();
let dir: string;
let host: RunningHost | undefined;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ariadne-identities-'));
});

afterEach(async () => {
  await host?.close();
  host = undefined;
  rmSync(dir, { recursive: true, force: true });
});

async function start() {
  host = await startHost({
    token: TOKEN,
    databasePath: join(dir, 'workspace.db'),
    port: 0,
  });
  return {
    app: await connectClient(host.url, TOKEN),
    other: await connectClient(host.url, TOKEN),
  };
}

const errorOf = (response: RpcResponse) =>
  'error' in response ? response.error.message : undefined;

describe('identities', () => {
  it('starts with Personal on each tool’s own connection, as the default', async () => {
    const { app } = await start();
    const setup = result<IdentitySetup>(await app.call('identities.list'));
    expect(setup.identities).toEqual([
      {
        id: setup.defaultId,
        name: 'Personal',
        connections: {
          claude: 'claude',
          codex: 'codex',
          gemini: 'gemini',
          copilot: 'copilot',
        },
        git: NO_GIT,
        browserProfile: null,
        limits: DEFAULT_LIMITS,
      },
    ]);
    // Asked again, it is the same one: made once.
    expect(result<IdentitySetup>(await app.call('identities.list'))).toEqual(
      setup,
    );
  });

  it('changes one tool’s connection without resetting another changed meanwhile', async () => {
    const { app } = await start();
    const { added } = result<ConnectionSetup>(
      await app.call('connections.add', { harness: 'claude', name: 'Work' }),
    );
    const { added: allAdded } = result<ConnectionSetup>(
      await app.call('connections.add', { harness: 'codex', name: 'Work' }),
    );
    const claudeId = added.find((one) => one.harness === 'claude')!.id;
    const codexAdded = allAdded.filter((one) => one.harness === 'codex');
    const setup = result<IdentitySetup>(
      await app.call('identities.add', { name: 'Work' }),
    );
    const id = setup.identities.find((one) => one.name === 'Work')!.id;
    // Two quick picks, the second sent before the first one's answer.
    const [first, second] = await Promise.all([
      app.call('identities.update', {
        id,
        connections: { claude: added[0]!.id },
      }),
      app.call('identities.update', {
        id,
        connections: { codex: codexAdded[0]!.id },
      }),
    ]);
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    const now = result<IdentitySetup>(await app.call('identities.list'));
    expect(now.identities.find((one) => one.id === id)!.connections).toEqual({
      claude: claudeId,
      codex: codexAdded[0]!.id,
      gemini: 'gemini',
      copilot: 'copilot',
    });
  });

  it('adds, renames and picks connections, telling other clients', async () => {
    const { app, other } = await start();
    const { added } = result<ConnectionSetup>(
      await app.call('connections.add', { harness: 'claude', name: 'Work' }),
    );
    const workClaude = added[0]!.id;
    let setup = result<IdentitySetup>(
      await app.call('identities.add', { name: '  Work  ' }),
    );
    const work = setup.identities.find((one) => one.name === 'Work')!;
    expect(work.connections.claude).toBe('claude');
    setup = result<IdentitySetup>(
      await app.call('identities.update', {
        id: work.id,
        name: 'Office',
        connections: {
          claude: workClaude,
          codex: 'codex',
          gemini: 'gemini',
          copilot: 'copilot',
        },
      }),
    );
    expect(setup.identities.find((one) => one.id === work.id)).toEqual({
      id: work.id,
      name: 'Office',
      connections: {
        claude: workClaude,
        codex: 'codex',
        gemini: 'gemini',
        copilot: 'copilot',
      },
      git: NO_GIT,
      browserProfile: null,
      limits: DEFAULT_LIMITS,
    });
    expect(other.events.at(-1)).toEqual({
      type: 'event',
      event: 'identities.changed',
      data: setup,
    });
  });

  it('answers a removal with the setup as it is when the sign-out ends', async () => {
    const { app, other } = await start();
    const add = async (name: string) =>
      result<IdentitySetup>(
        await app.call('identities.add', { name }),
      ).identities.find((one) => one.name === name)!;
    const work = await add('Work');
    const side = await add('Side');
    // A sign-in folder makes the removal wait on the sign-out.
    mkdirSync(gitHubFolder(dir, work.id), { recursive: true });
    const [removed] = await Promise.all([
      app.call('identities.remove', { id: work.id }),
      other.call('identities.setDefault', { id: side.id }),
    ]);
    const fresh = result<IdentitySetup>(await app.call('identities.list'));
    expect(fresh.defaultId).toBe(side.id);
    expect(result<IdentitySetup>(removed)).toEqual(fresh);
  });

  it('keeps the browser profile its agents use, and lets it follow Settings again', async () => {
    const { app } = await start();
    let setup = result<IdentitySetup>(
      await app.call('identities.add', { name: 'Work' }),
    );
    const id = setup.identities.find((one) => one.name === 'Work')!.id;
    const pick = (browserProfile: string | null) =>
      app.call('identities.update', { id, browserProfile });
    setup = result<IdentitySetup>(await pick('p-work1'));
    expect(setup.identities.find((one) => one.id === id)!.browserProfile).toBe(
      'p-work1',
    );
    expect(errorOf(await pick('Not a profile'))).toBeDefined();
    setup = result<IdentitySetup>(await pick(null));
    expect(
      setup.identities.find((one) => one.id === id)!.browserProfile,
    ).toBeNull();
  });

  it('keeps what an identity does when its plan runs out, and the order of its tools', async () => {
    const { app, other } = await start();
    const first = result<IdentitySetup>(await app.call('identities.list'))
      .identities[0]!;
    // Wait for it to reset, tools in the usual order: what every one starts with.
    expect(first.limits).toEqual({
      policy: 'wait',
      order: ['claude', 'codex', 'gemini', 'antigravity', 'copilot'],
    });
    let setup = result<IdentitySetup>(
      await app.call('identities.update', {
        id: first.id,
        limits: { policy: 'next', order: ['copilot', 'codex'] },
      }),
    );
    // Tools left out of a list come after it.
    expect(setup.identities[0]!.limits).toEqual({
      policy: 'next',
      order: ['copilot', 'codex', 'claude', 'gemini', 'antigravity'],
    });
    expect(other.events.at(-1)).toMatchObject({ event: 'identities.changed' });
    // Only what is given changes.
    setup = result<IdentitySetup>(
      await app.call('identities.update', {
        id: first.id,
        limits: { policy: 'ask' },
      }),
    );
    expect(setup.identities[0]!.limits).toEqual({
      policy: 'ask',
      order: ['copilot', 'codex', 'claude', 'gemini', 'antigravity'],
    });
    const twice = await app.call('identities.update', {
      id: first.id,
      limits: { order: ['codex', 'codex'] },
    });
    expect(twice).toHaveProperty('error');
    const unknown = await app.call('identities.update', {
      id: first.id,
      limits: { policy: 'rotate' },
    });
    expect(unknown).toHaveProperty('error');
  });

  it('keeps an identity’s Git author, GitHub account and SSH key path', async () => {
    const { app } = await start();
    let setup = result<IdentitySetup>(
      await app.call('identities.add', { name: 'Work' }),
    );
    const id = setup.identities.find((one) => one.name === 'Work')!.id;
    const update = (git: Record<string, string>) =>
      app.call('identities.update', { id, git });
    setup = result<IdentitySetup>(
      await update({
        name: ' Me at Work ',
        email: 'me@work.example',
        github: '@me-work',
        sshKey: '~/.ssh/work',
      }),
    );
    expect(setup.identities.find((one) => one.id === id)!.git).toEqual({
      name: 'Me at Work',
      email: 'me@work.example',
      github: 'me-work',
      sshKey: '~/.ssh/work',
    });
    // Only what is sent changes; empty clears it.
    setup = result<IdentitySetup>(await update({ name: '' }));
    expect(setup.identities.find((one) => one.id === id)!.git).toMatchObject({
      name: null,
      email: 'me@work.example',
    });
    for (const bad of [
      { email: 'not an email' },
      { github: 'me_work' },
      { sshKey: '.ssh/work' },
      { name: 'a\nb' },
    ])
      expect(errorOf(await update(bad))).toBeDefined();
  });

  it('refuses another tool’s connection, a removed one and a name in use', async () => {
    const { app } = await start();
    const { identities } = result<IdentitySetup>(
      await app.call('identities.list'),
    );
    const personal = identities[0]!;
    const set = (claude: string) =>
      app.call('identities.update', {
        id: personal.id,
        connections: {
          claude,
          codex: 'codex',
          gemini: 'gemini',
          copilot: 'copilot',
        },
      });
    expect(errorOf(await set('codex'))).toBeDefined();
    expect(errorOf(await set('claude-ffffffff'))).toContain('was removed');
    expect(
      errorOf(await app.call('identities.add', { name: 'personal' })),
    ).toContain('already an identity called personal');
  });

  it.each(['codex', 'copilot'])(
    'refuses to remove a %s connection an identity picks',
    async (harness) => {
      const { app } = await start();
      const { added } = result<ConnectionSetup>(
        await app.call('connections.add', { harness, name: 'Work' }),
      );
      await app.call('identities.add', {
        name: 'Work',
        connections: {
          claude: 'claude',
          codex: 'codex',
          gemini: 'gemini',
          copilot: 'copilot',
          [harness]: added[0]!.id,
        },
      });
      expect(
        errorOf(await app.call('connections.remove', { id: added[0]!.id })),
      ).toContain('Work uses this connection');
    },
  );

  it('moves projects to the default when their identity is deleted, and keeps the default', async () => {
    const { app, other } = await start();
    const setup = result<IdentitySetup>(
      await app.call('identities.add', { name: 'Work' }),
    );
    const work = setup.identities.find((one) => one.name === 'Work')!;
    const project = result<Project>(
      await app.call('projects.create', { name: 'Day job' }),
    );
    const moved = result<Project>(
      await app.call('projects.update', {
        id: project.id,
        identityId: work.id,
      }),
    );
    expect(moved.identityId).toBe(work.id);

    expect(
      errorOf(await app.call('identities.remove', { id: setup.defaultId })),
    ).toContain('Personal is the default identity');

    const after = result<IdentitySetup>(
      await app.call('identities.remove', { id: work.id }),
    );
    expect(after.identities.map((one) => one.name)).toEqual(['Personal']);
    const [listed] = result<Project[]>(await app.call('projects.list'));
    expect(listed?.identityId).toBeNull();
    expect(other.events.map((event) => event.event)).toContain(
      'projects.changed',
    );
    expect(
      errorOf(
        await app.call('projects.update', {
          id: project.id,
          identityId: work.id,
        }),
      ),
    ).toContain('That identity was deleted');
  });

  it('makes another identity the default', async () => {
    const { app } = await start();
    const setup = result<IdentitySetup>(
      await app.call('identities.add', { name: 'Work' }),
    );
    const work = setup.identities.find((one) => one.name === 'Work')!;
    const after = result<IdentitySetup>(
      await app.call('identities.setDefault', { id: work.id }),
    );
    expect(after.defaultId).toBe(work.id);
    // Personal can go now that it is not the default.
    expect(
      errorOf(await app.call('identities.remove', { id: setup.defaultId })),
    ).toBeUndefined();
  });

  it('refuses to delete an identity a run works as', () => {
    const database = openDatabase(':memory:');
    const { db } = database;
    try {
      const store = new IdentityStore({
        db,
        connections: { find: () => undefined },
      });
      const work = store
        .add('Work')
        .identities.find((one) => one.name === 'Work')!;
      const at = new Date().toISOString();
      db.insert(projects)
        .values({
          id: 'p',
          name: 'Game',
          position: 0,
          createdAt: at,
          updatedAt: at,
        })
        .run();
      db.insert(agentRuns)
        .values({
          id: 'r',
          projectId: 'p',
          folder: '/game',
          title: 'Fix',
          permissionMode: 'acceptEdits',
          status: 'waiting',
          identityId: work.id,
          identityName: 'Work',
          createdAt: at,
          updatedAt: at,
        })
        .run();
      expect(() => store.remove(work.id)).toThrow(
        'A run is working as Work. Delete it once it ends.',
      );
    } finally {
      database.close();
    }
  });

  it('keeps no column that could hold a token', async () => {
    await start();
    const sqlite = new Database(join(dir, 'workspace.db'), { readonly: true });
    try {
      const columns = sqlite
        .prepare(`SELECT name FROM pragma_table_info('identities')`)
        .all() as { name: string }[];
      expect(columns.map((column) => column.name).sort()).toEqual([
        // A browser profile's id, never its cookies.
        'browser_profile',
        'claude',
        'codex',
        'copilot',
        'created_at',
        'gemini',
        'git_email',
        'git_name',
        'github',
        'id',
        // What a run does at a plan's limit, and the tools' order.
        'limit_order',
        'limit_policy',
        'name',
        // A path, never the key.
        'ssh_key',
      ]);
    } finally {
      sqlite.close();
    }
  });
});
