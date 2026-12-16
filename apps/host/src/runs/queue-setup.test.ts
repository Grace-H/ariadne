import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { setSetup } from '../repository-setup/store.ts';
import {
  assistant,
  create,
  database,
  dir,
  fakeClaude,
  folder,
  projectId,
  until,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

/** The setup step of a queued run's copy (#1081), with a real repository and shell. */
describe('setting up a run’s copy', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  let worktrees: string;
  /** What the agent saw in its folder when its turn began. */
  let seen: string[];

  beforeEach(() => {
    worktrees = join(dir, 'worktrees');
    seen = [];
    git(folder, 'init', '-q', '-b', 'main');
    writeFileSync(join(folder, '.gitignore'), '.env\n');
    writeFileSync(join(folder, 'README.md'), 'Game\n');
    git(folder, 'add', '.');
    git(folder, 'commit', '-q', '-m', 'Start');
    writeFileSync(join(folder, '.env'), 'KEY=1\n');
  });

  const agent = () =>
    fakeClaude(function* (_text, options) {
      const cwd = options.cwd!;
      seen.push(
        [
          existsSync(join(cwd, 'installed.txt'))
            ? 'installed'
            : 'not installed',
          existsSync(join(cwd, '.env')) ? 'env' : 'no env',
        ].join(','),
      );
      yield assistant({ type: 'text', text: 'Done' });
    });

  const root = () => realpathSync(folder);
  const node = (code: string) => `node -e "${code}"`;
  /**
   * A path to write inside `node(…)`'s quotes: a Windows path's `\` would
   * start an escape there (`\r` in `C:\Users\runneradmin`), and Node
   * takes `/` on every system.
   */
  const quoted = (path: string) => `'${path.replaceAll('\\', '/')}'`;
  const start = (runs: ReturnType<typeof create>) =>
    runs.start({
      projectId,
      prompt: 'Alpha',
      permissionMode: 'acceptEdits',
      queue: true,
    });

  it('copies the chosen files and runs the command before the agent hears anything', async () => {
    setSetup(database.db, projectId, root(), {
      command: node(
        "require('fs').writeFileSync('installed.txt','x');console.log('installed 3 packages')",
      ),
      copy: ['.env'],
    });
    const runs = create(agent(), { worktrees });
    const { id } = await start(runs);
    await until(runs, () => runs.get(id).status === 'done');
    expect(seen).toEqual(['installed,env']);
    expect(runs.get(id).setup).toBe('done');
    const events = runs.read(id).events;
    expect(
      events
        .filter((event) => event.kind === 'setup')
        .map((event) => event.state),
    ).toEqual(['running', 'done']);
    expect(events).toContainEqual(
      expect.objectContaining({
        kind: 'setup',
        state: 'done',
        output: 'installed 3 packages',
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        kind: 'note',
        text: 'Copied into the run’s copy: .env.',
      }),
    );
  });

  it('stops a run whose setup fails, with the output, and sends nothing to the agent', async () => {
    setSetup(database.db, projectId, root(), {
      command: node("console.error('registry unreachable');process.exit(1)"),
      copy: [],
    });
    const claude = agent();
    const runs = create(claude, { worktrees });
    const { id } = await start(runs);
    await until(runs, () => runs.get(id).status === 'failed');
    const run = runs.get(id);
    expect(run).toMatchObject({ setup: 'failed', review: 'pending' });
    expect(run.error).toMatch(/Setting up .* failed/);
    expect(claude.calls).toHaveLength(0);
    expect(runs.read(id).events).toContainEqual(
      expect.objectContaining({
        kind: 'setup',
        state: 'failed',
        output: expect.stringContaining('registry unreachable'),
      }),
    );
  });

  it('retries in the same copy with the same prompt, and the agent starts once setup works', async () => {
    const marker = join(dir, 'fixed');
    setSetup(database.db, projectId, root(), {
      command: node(
        `const fs=require('fs');if(!fs.existsSync(${quoted(marker)}))process.exit(2);fs.writeFileSync('installed.txt','x')`,
      ),
      copy: [],
    });
    const claude = agent();
    const runs = create(claude, { worktrees });
    const { id } = await start(runs);
    await until(runs, () => runs.get(id).status === 'failed');
    const branch = runs.get(id).branch;
    writeFileSync(marker, 'ok');
    runs.retrySetup(id);
    await until(runs, () => runs.get(id).status === 'done');
    expect(seen).toEqual(['installed,no env']);
    expect(runs.get(id)).toMatchObject({ setup: 'done', error: null });
    expect(runs.get(id).review).not.toBe('discarded');
    expect(claude.contents).toHaveLength(1);
    expect(runs.get(id).branch).toBe(branch);
  });

  it('refuses Retry for a run whose setup did not fail', async () => {
    const runs = create(agent(), { worktrees });
    const { id } = await start(runs);
    await until(runs, () => runs.get(id).status === 'done');
    expect(runs.get(id).setup).toBeNull();
    expect(() => runs.retrySetup(id)).toThrow(/did not fail/);
  });

  it('does not set up again when a finished run is replied to', async () => {
    const counter = join(dir, 'count.txt');
    setSetup(database.db, projectId, root(), {
      command: node(`require('fs').appendFileSync(${quoted(counter)},'x')`),
      copy: [],
    });
    const runs = create(agent(), { worktrees });
    const { id } = await start(runs);
    await until(runs, () => runs.get(id).status === 'done');
    await runs.reply(id, 'Again');
    await until(
      runs,
      () => seen.length === 2 && runs.get(id).status === 'done',
    );
    expect(readFileSync(counter, 'utf8')).toBe('x');
  });

  it('runs nothing for a repository with no setup', async () => {
    const runs = create(agent(), { worktrees });
    const { id } = await start(runs);
    await until(runs, () => runs.get(id).status === 'done');
    expect(runs.get(id).setup).toBeNull();
    expect(runs.read(id).events.some((event) => event.kind === 'setup')).toBe(
      false,
    );
  });

  it('stops the setup command when the run is taken out of the queue', async () => {
    setSetup(database.db, projectId, root(), {
      command: node('setTimeout(()=>{},60000)'),
      copy: [],
    });
    const claude = agent();
    const runs = create(claude, { worktrees });
    const { id } = await start(runs);
    await until(runs, () =>
      runs.read(id).events.some((event) => event.kind === 'setup'),
    );
    await runs.stop(id);
    await until(runs, () => runs.get(id).status === 'stopped');
    // Give the stopped command time to end and the launch step to settle.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(runs.get(id).status).toBe('stopped');
    expect(claude.calls).toHaveLength(0);
  });
});
