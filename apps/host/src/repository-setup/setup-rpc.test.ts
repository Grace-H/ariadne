import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { repositoryStateFeature } from '../repository-state/rpc.ts';
import { openWorkspace, type Workspace } from '../workspace.ts';

describe('a repository’s setup in the project', () => {
  let scratch: string;
  let database: OpenedDatabase;
  let workspace: Workspace;
  let heard: unknown[];
  let feature: ReturnType<typeof repositoryStateFeature>;

  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
      { cwd, encoding: 'utf8' },
    ).trim();
  const call = (method: string, params: unknown) =>
    (
      feature.handlers as unknown as Record<
        string,
        (params: unknown, connection: never) => Promise<never>
      >
    )[method]!(params, undefined as never);

  beforeAll(() => {
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'ariadne-setup-rpc-')));
    database = openDatabase(':memory:');
    workspace = openWorkspace(database.db, {});
    heard = [];
    feature = repositoryStateFeature({
      workspace,
      db: database.db,
      dataFolder: undefined,
      tracker: { begin: () => () => {} } as never,
      clients: { broadcast: (event) => heard.push(event) },
    });
  });
  afterAll(async () => {
    await feature.close?.();
    database.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  function repository(name: string): string {
    const root = join(scratch, name);
    execFileSync('mkdir', [root]);
    git(root, 'init', '-q', '-b', 'main');
    writeFileSync(join(root, '.gitignore'), '.env\n');
    writeFileSync(join(root, 'pnpm-lock.yaml'), '');
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'Start');
    writeFileSync(join(root, '.env'), 'KEY=1\n');
    return root;
  }

  it('suggests a command from the lock file and finds the files that could be copied', async () => {
    const root = repository('suggest');
    const project = workspace.projects.create('Suggest', '', [root]);
    const state = (await call('repositories.state', {
      projectId: project.id,
    })) as { repositories: { setup: unknown }[] };
    expect(state.repositories[0]!.setup).toEqual({
      command: null,
      suggested: {
        file: 'pnpm-lock.yaml',
        command: 'pnpm install --frozen-lockfile',
      },
      copy: [],
      candidates: ['.env'],
      last: null,
    });
  });

  it('keeps the command and the files, tells the windows, and forgets them when cleared', async () => {
    const root = repository('keep');
    const project = workspace.projects.create('Keep', '', [root]);
    heard.length = 0;
    const set = (await call('repositories.setSetup', {
      projectId: project.id,
      root,
      command: 'pnpm install',
      copy: ['.env', '.env'],
    })) as { repositories: { setup: Record<string, unknown> }[] };
    expect(set.repositories[0]!.setup).toMatchObject({
      command: 'pnpm install',
      copy: ['.env'],
      candidates: [],
    });
    expect(heard).toContainEqual({
      type: 'event',
      event: 'repositories.state',
      data: { projectId: project.id },
    });
    // Leaving a field out keeps it, so two quick edits don't undo each other.
    const kept = (await call('repositories.setSetup', {
      projectId: project.id,
      root,
      copy: ['.env.local'],
    })) as { repositories: { setup: Record<string, unknown> }[] };
    expect(kept.repositories[0]!.setup).toMatchObject({
      command: 'pnpm install',
      copy: ['.env.local'],
    });
    const cleared = (await call('repositories.setSetup', {
      projectId: project.id,
      root,
      command: null,
      copy: [],
    })) as { repositories: { setup: Record<string, unknown> }[] };
    expect(cleared.repositories[0]!.setup).toMatchObject({
      command: null,
      copy: [],
    });
  });

  it('refuses a repository the project does not link', async () => {
    const root = repository('other');
    const project = workspace.projects.create('Other', '', []);
    await expect(
      call('repositories.setSetup', {
        projectId: project.id,
        root,
        command: 'x',
        copy: [],
      }),
    ).rejects.toThrow('not linked');
  });

  it('runs the command in the linked folder now and answers what it printed', async () => {
    const root = repository('run');
    const project = workspace.projects.create('Run', '', [root]);
    await expect(
      call('repositories.runSetup', { projectId: project.id, root }),
    ).rejects.toThrow('no setup command');
    await call('repositories.setSetup', {
      projectId: project.id,
      root,
      command: `node -e "require('fs').writeFileSync('ran.txt','x');console.log('ok')"`,
      copy: [],
    });
    const result = await call('repositories.runSetup', {
      projectId: project.id,
      root,
    });
    expect(result).toEqual({
      command: expect.stringContaining('ran.txt'),
      ok: true,
      output: 'ok',
    });
    expect(readFileSync(join(root, 'ran.txt'), 'utf8')).toBe('x');
  });

  it('answers a failing command with its output rather than an error', async () => {
    const root = repository('fail');
    const project = workspace.projects.create('Fail', '', [root]);
    await call('repositories.setSetup', {
      projectId: project.id,
      root,
      command: `node -e "console.error('nope');process.exit(1)"`,
      copy: [],
    });
    expect(
      await call('repositories.runSetup', { projectId: project.id, root }),
    ).toMatchObject({ ok: false, output: expect.stringContaining('nope') });
  });

  it('keeps how the command last ended, so Ready to work can say when it failed', async () => {
    const root = repository('last');
    const project = workspace.projects.create('Last', '', [root]);
    const command = `node -e "console.error('no network');process.exit(1)"`;
    await call('repositories.setSetup', {
      projectId: project.id,
      root,
      command,
      copy: [],
    });
    await call('repositories.runSetup', { projectId: project.id, root });
    const failed = (await call('repositories.state', {
      projectId: project.id,
    })) as { repositories: { setup: { last: Record<string, unknown> } }[] };
    expect(failed.repositories[0]!.setup.last).toMatchObject({
      command,
      ok: false,
      output: expect.stringContaining('no network'),
    });
    // A command that works replaces it.
    const fixed = `node -e "console.log('fine')"`;
    await call('repositories.setSetup', {
      projectId: project.id,
      root,
      command: fixed,
      copy: [],
    });
    await call('repositories.runSetup', { projectId: project.id, root });
    const after = (await call('repositories.state', {
      projectId: project.id,
    })) as { repositories: { setup: { last: Record<string, unknown> } }[] };
    expect(after.repositories[0]!.setup.last).toMatchObject({
      command: fixed,
      ok: true,
    });
  });

  it('lists what a repository brings: MCP servers, skills and hooks, by name', async () => {
    const root = repository('brings');
    execFileSync('mkdir', ['-p', join(root, '.claude', 'skills', 'review')]);
    execFileSync('mkdir', ['-p', join(root, '.claude', 'skills', 'empty')]);
    writeFileSync(join(root, '.claude', 'skills', 'review', 'SKILL.md'), '# x');
    writeFileSync(
      join(root, '.mcp.json'),
      JSON.stringify({ mcpServers: { github: {}, db: { command: 'x' } } }),
    );
    writeFileSync(
      join(root, '.claude', 'settings.json'),
      JSON.stringify({ hooks: { PreToolUse: [], Stop: [] } }),
    );
    const project = workspace.projects.create('Brings', '', [root]);
    expect(
      await call('repositories.brings', { projectId: project.id }),
    ).toEqual({
      projectId: project.id,
      repositories: [
        {
          root,
          name: 'brings',
          mcpServers: ['db', 'github'],
          skills: ['review'],
          hooks: ['PreToolUse', 'Stop'],
        },
      ],
    });
  });

  it('reads a repository with broken or oversized files as bringing nothing', async () => {
    const root = repository('broken');
    writeFileSync(join(root, '.mcp.json'), '{ not json');
    execFileSync('mkdir', ['-p', join(root, '.claude')]);
    writeFileSync(join(root, '.claude', 'settings.json'), 'x'.repeat(300_000));
    // A pipe would block an open for ever; it is skipped, not opened.
    rmSync(join(root, '.mcp.json'));
    execFileSync('mkfifo', [join(root, '.mcp.json')]);
    const project = workspace.projects.create('Broken', '', [root]);
    const brings = (await call('repositories.brings', {
      projectId: project.id,
    })) as { repositories: Record<string, unknown>[] };
    expect(brings.repositories[0]).toMatchObject({
      mcpServers: [],
      skills: [],
      hooks: [],
    });
  });
});
