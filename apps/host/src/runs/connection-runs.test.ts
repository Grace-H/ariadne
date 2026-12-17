import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AddedConnection } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { SpawnCodex } from '../codex/codex.ts';
import { fakeCodex } from './codex-stand-in.ts';
import { IdentityStore } from '../identities/store.ts';
import {
  assistant,
  create,
  database,
  fakeClaude,
  projectId,
  projects,
  settled,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

const WORK: AddedConnection = {
  id: 'claude-0a1b2c3d',
  harness: 'claude',
  name: 'Work',
  folder: '/home/ada/.claude-work',
  own: false,
};

/** Connections as a store would find them; removing one empties it. */
function connections(...list: AddedConnection[]) {
  const kept = new Map(list.map((one) => [one.id as string, one]));
  return {
    find: (id: string) => kept.get(id),
    remove: (id: string) => kept.delete(id),
  };
}

/**
 * Makes a Work identity on `connections` and sets the project to it.
 * Answers how to change it later.
 */
function workAs(
  finder: ReturnType<typeof connections>,
  picks: { claude?: string; codex?: string } = {},
) {
  const identities = new IdentityStore({
    db: database.db,
    connections: finder,
  });
  const setup = identities.add('Work', {
    claude: (picks.claude ?? 'claude') as 'claude',
    codex: (picks.codex ?? 'codex') as 'codex',
    gemini: 'gemini',
    copilot: 'copilot',
  });
  const work = setup.identities.find((one) => one.name === 'Work')!;
  projects.update(projectId, { identityId: work.id });
  return { identities, work };
}

describe('runs on a connection', () => {
  it('uses the chosen connection for a run and replies without changing the project', async () => {
    const claude = fakeClaude(() => []);
    const kept = connections(WORK);
    const { identities, work } = workAs(kept, { claude: WORK.id });
    projects.update(projectId, { identityId: null });
    identities.update(work.id, {
      git: { name: 'Ada', email: 'ada@work.example', github: 'ada-work' },
    });
    const runs = create(claude, { connections: kept });
    const params = {
      projectId,
      prompt: 'Fix the jump',
      permissionMode: 'plan',
    } as const;
    const run = await runs.start({ ...params, identityId: work.id });
    expect(run.identity).toEqual({ id: work.id, name: 'Work', chosen: true });
    expect(run.git).toEqual({
      author: 'Ada <ada@work.example>',
      github: 'ada-work',
    });
    await settled(runs, run.id);
    identities.update(work.id, { connections: { claude: 'claude' } });
    await runs.reply(run.id, 'Again');
    await settled(runs, run.id);
    expect(claude.calls.map((call) => call.env?.['CLAUDE_CONFIG_DIR'])).toEqual(
      [WORK.folder, WORK.folder],
    );
    expect(projects.get(projectId).identityId).toBeNull();
    identities.remove(work.id);
    await expect(
      runs.start({ ...params, identityId: work.id }),
    ).rejects.toThrow('identity was deleted');
    expect((await runs.start(params)).identity?.name).toBe('Personal');
  });

  it('starts Claude Code with the project identity’s connection, and replies keep it', async () => {
    const claude = fakeClaude(() => []);
    const kept = connections(WORK);
    const { identities, work } = workAs(kept, { claude: WORK.id });
    const runs = create(claude, { connections: kept });
    const run = await runs.start({
      projectId,
      prompt: 'Fix the jump',
      harness: 'claude',
      permissionMode: 'acceptEdits',
    });
    expect(run.connection).toBe(WORK.id);
    expect(run.identity).toEqual({ id: work.id, name: 'Work' });
    // Edits apply to the next run, not to this one's replies.
    identities.update(work.id, { name: 'Office' });
    await settled(runs, run.id);
    await runs.reply(run.id, 'Now the landing');
    await settled(runs, run.id);

    expect(claude.calls).toHaveLength(2);
    for (const options of claude.calls) {
      expect(options.env?.['CLAUDE_CONFIG_DIR']).toBe(WORK.folder);
      // Nothing the host inherited can point it at another sign-in.
      expect(options.env).toHaveProperty('CODEX_HOME', undefined);
      expect(options.env).toHaveProperty(
        'CLAUDE_SECURESTORAGE_CONFIG_DIR',
        undefined,
      );
    }
    expect(claude.calls[1]?.resume).toBe('session-1');
    expect(runs.get(run.id).identity?.name).toBe('Work');
  });

  it('runs a project without an identity as the default one, on each tool’s own connection', async () => {
    const claude = fakeClaude(() => []);
    const runs = create(claude, { connections: connections(WORK) });
    const run = await runs.start({
      projectId,
      prompt: 'Fix the jump',
      harness: 'claude',
      permissionMode: 'acceptEdits',
    });
    expect(run.connection).toBe('claude');
    expect(run.identity?.name).toBe('Personal');
    await settled(runs, run.id);
    expect(claude.calls[0]?.env).not.toHaveProperty('CLAUDE_CONFIG_DIR');
    expect(claude.calls[0]?.env?.['PATH']).toBe('/bin');
  });

  it('starts Codex with the connection’s own folder', async () => {
    const codex = fakeCodex(() => {});
    const envs: (Record<string, string | undefined> | undefined)[] = [];
    const spawn: SpawnCodex = (path, options) => {
      envs.push(options.env);
      return codex.spawn(path, options);
    };
    const kept = connections({
      id: 'codex-9f8e7d6c',
      harness: 'codex',
      name: 'Work',
      folder: '/home/ada/.codex-work',
      own: false,
    });
    workAs(kept, { codex: 'codex-9f8e7d6c' });
    const runs = create(
      fakeClaude(() => []),
      {
        codex: { path: () => Promise.resolve('/found/codex'), spawn },
        connections: kept,
      },
    );
    const run = await runs.start({
      projectId,
      prompt: 'Fix the jump',
      harness: 'codex',
      permissionMode: 'acceptEdits',
    });
    await settled(runs, run.id);
    expect(envs[0]?.['CODEX_HOME']).toBe('/home/ada/.codex-work');
  });

  it('fails a run whose identity’s connection was removed, never falling back', async () => {
    const claude = fakeClaude(() => []);
    const kept = connections(WORK);
    workAs(kept, { claude: WORK.id });
    kept.remove(WORK.id);
    const runs = create(claude, { connections: kept });
    const run = await runs.start({
      projectId,
      prompt: 'Fix the jump',
      harness: 'claude',
      permissionMode: 'acceptEdits',
    });
    const ended = await settled(runs, run.id);
    expect(ended.status).toBe('failed');
    expect(ended.error).toContain('was removed');
    expect(claude.calls).toEqual([]);
  });

  it('names the identity when its connection is signed out', async () => {
    const claude = fakeClaude(
      function* () {
        yield {
          ...assistant({ type: 'text', text: 'Not logged in' }),
          error: 'authentication_failed',
        } as SDKMessage;
      },
      { isError: true },
    );
    const kept = connections(WORK);
    workAs(kept, { claude: WORK.id });
    const runs = create(claude, { connections: kept });
    const run = await runs.start({
      projectId,
      prompt: 'Fix the jump',
      harness: 'claude',
      permissionMode: 'acceptEdits',
    });
    const ended = await settled(runs, run.id);
    expect(ended.status).toBe('failed');
    expect(ended.error).toBe(
      'Work is not signed in to Claude Code on this connection. Choose Sign in… to sign it in from Settings, then reply to try again.',
    );
  });

  it('names a non-default identity on its tool’s own sign-in when it is signed out', async () => {
    const claude = fakeClaude(
      function* () {
        yield {
          ...assistant({ type: 'text', text: 'Not logged in' }),
          error: 'authentication_failed',
        } as SDKMessage;
      },
      { isError: true },
    );
    const kept = connections(WORK);
    workAs(kept);
    const runs = create(claude, { connections: kept });
    const run = await runs.start({
      projectId,
      prompt: 'Fix the jump',
      harness: 'claude',
      permissionMode: 'acceptEdits',
    });
    const ended = await settled(runs, run.id);
    expect(ended.error).toMatch(
      /^Working as Work: Claude Code is not signed in/,
    );
  });

  it('fails a reply once its connection is removed, never falling back', async () => {
    const claude = fakeClaude(() => []);
    const kept = connections(WORK);
    workAs(kept, { claude: WORK.id });
    const runs = create(claude, { connections: kept });
    const run = await runs.start({
      projectId,
      prompt: 'Fix the jump',
      harness: 'claude',
      permissionMode: 'acceptEdits',
    });
    await settled(runs, run.id);
    kept.remove(WORK.id);
    await runs.reply(run.id, 'Now the landing');
    const ended = await settled(runs, run.id);
    expect(ended.status).toBe('failed');
    expect(ended.error).toContain(
      'The connection this run signs in with was removed',
    );
    expect(claude.calls).toHaveLength(1);
  });
});

describe('models on a connection', () => {
  const OTHER: AddedConnection = {
    ...WORK,
    id: 'claude-1a2b3c4d',
    folder: '/home/ada/.claude-other',
  };
  const modelOf = (id: string) => ({
    value: id,
    resolvedModel: `claude-${id}-5-5`,
    displayName: id,
    description: `${id} 5.5 · test`,
  });
  /** Each account sees its own models, found by its sign-in folder. */
  const bySignIn = vi.fn((options: { env?: Record<string, unknown> }) => {
    const folder = options.env?.['CLAUDE_CONFIG_DIR'];
    return Promise.resolve(
      folder === WORK.folder
        ? [modelOf('work')]
        : folder === OTHER.folder
          ? [modelOf('other')]
          : [modelOf('own')],
    );
  });

  it('lists the models of each sign-in apart, and asks again after sign-out', async () => {
    const runs = create(
      fakeClaude(() => []),
      {
        connections: connections(WORK, OTHER),
        askClaudeModels: bySignIn,
      },
    );
    const ids = async (connection?: string) =>
      (await runs.modelLists.on('claude', connection)).models.map((m) => m.id);
    expect(await ids()).toEqual(['claude-own-5-5']);
    expect(await ids(WORK.id)).toEqual(['claude-work-5-5']);
    expect(await ids(OTHER.id)).toEqual(['claude-other-5-5']);
    expect(await ids(WORK.id)).toEqual(['claude-work-5-5']);
    expect(bySignIn).toHaveBeenCalledTimes(3);
    runs.forgetModels('claude', WORK.id);
    await ids(WORK.id);
    expect(bySignIn).toHaveBeenCalledTimes(4);
  });

  it('shows no models for a removed connection, or one of another tool', async () => {
    const runs = create(
      fakeClaude(() => []),
      {
        connections: connections(WORK),
        askClaudeModels: bySignIn,
      },
    );
    const gone = await runs.modelLists.on('claude', 'claude-ffffffff');
    expect(gone).toEqual({ models: [], unverified: true });
    await expect(runs.modelLists.on('codex', WORK.id)).rejects.toThrow(
      /not a codex/,
    );
  });

  it('marks an added connection whose tool cannot list as unverified, without Claude’s family', async () => {
    const runs = create(
      fakeClaude(() => []),
      {
        connections: connections(WORK),
        askClaudeModels: () => Promise.resolve([]),
      },
    );
    expect(await runs.modelLists.on('claude', WORK.id)).toEqual({
      models: [],
      unverified: true,
    });
    const own = await runs.modelLists.on('claude');
    expect(own.unverified).toBe(true);
    expect(own.models.length).toBeGreaterThan(0);
  });
});
