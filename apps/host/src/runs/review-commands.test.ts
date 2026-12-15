import type { ReviewOutput } from '@ariadne/contracts';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KEPT_OUTPUTS,
  OUTPUT_LIMIT,
  commandEnv,
  forgetOldest,
} from './review/commands.ts';
import {
  assistant,
  create,
  dir,
  fakeClaude,
  folder,
  projectId,
  until,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

describe('what a project command keeps and gets', () => {
  it('drops the oldest kept output once full, never one still running', () => {
    const kept = new Map<string, number>();
    for (let n = 0; n < KEPT_OUTPUTS; n++) kept.set(`run-${n}`, n);
    forgetOldest(kept, new Set(['run-0']));
    expect([...kept.keys()]).not.toContain('run-1');
    expect(kept.size).toBe(KEPT_OUTPUTS - 1);
    expect(kept.has('run-0')).toBe(true);
    // Room left: nothing goes.
    forgetOldest(kept, new Set());
    expect(kept.size).toBe(KEPT_OUTPUTS - 1);
    for (let n = 0; n < 100; n++) {
      kept.set(`more-${n}`, n);
      forgetOldest(kept, new Set(['run-0']));
    }
    expect(kept.size).toBeLessThanOrEqual(KEPT_OUTPUTS);
    expect(kept.has('run-0')).toBe(true);
  });

  it('gives the command the host’s environment without credentials', () => {
    const before = { ...process.env };
    process.env['GH_TOKEN'] = 'secret';
    process.env['NPM_TOKEN'] = 'secret';
    process.env['AWS_SECRET_ACCESS_KEY'] = 'secret';
    process.env['ANTHROPIC_API_KEY'] = 'secret';
    process.env['DB_PASSWORD'] = 'secret';
    process.env['NODE_ENV'] = 'test';
    process.env['ARIADNE_DATA_DIR'] = '/data';
    try {
      const env = commandEnv();
      for (const key of [
        'GH_TOKEN',
        'NPM_TOKEN',
        'AWS_SECRET_ACCESS_KEY',
        'ANTHROPIC_API_KEY',
        'DB_PASSWORD',
        'ARIADNE_DATA_DIR',
      ])
        expect(env[key]).toBeUndefined();
      expect(env['NODE_ENV']).toBe('test');
      expect(env['PATH']).toBe(process.env['PATH']);
    } finally {
      for (const key of Object.keys(process.env))
        if (!(key in before)) delete process.env[key];
      Object.assign(process.env, before);
    }
  });
});

describe('a project command in a run’s working copy', () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  let worktrees: string;

  beforeEach(() => {
    worktrees = join(dir, 'worktrees');
    git(folder, 'init', '-q', '-b', 'main');
    writeFileSync(
      join(folder, 'package.json'),
      JSON.stringify({
        scripts: {
          test: `node -e "process.stdout.write('x'.repeat(${OUTPUT_LIMIT * 2}) + 'END')"`,
          dev: 'node -e "setInterval(()=>{},1000)"',
        },
      }),
    );
    git(folder, 'add', '.');
    git(folder, 'commit', '-q', '-m', 'Start');
  });

  async function reviewing() {
    const claude = fakeClaude(async function* (_text, options) {
      writeFileSync(join(options.cwd!, 'note.txt'), 'done\n');
      yield assistant({ type: 'text', text: 'ok' });
    });
    const runs = create(claude, { worktrees });
    const { id } = await runs.start({
      projectId,
      prompt: 'Alpha task',
      permissionMode: 'acceptEdits',
      queue: true,
    });
    await until(runs, () => runs.get(id).status === 'done');
    return { runs, id, commands: runs.commands };
  }

  it('keeps only the end of a long output, after an ellipsis', async () => {
    const { id, commands } = await reviewing();
    const done = Promise.withResolvers<ReviewOutput>();
    commands.changed = (_, last) => {
      if (last.status !== 'running') done.resolve(last);
    };
    await commands.start(id, 'test');
    const last = await done.promise;
    expect(last.status).toBe('passed');
    expect(last.output.startsWith('…\n')).toBe(true);
    expect(last.output.length).toBeLessThanOrEqual(OUTPUT_LIMIT + 2);
    expect(last.output.endsWith('END')).toBe(true);
  });

  it('stops its commands when closed, and a late Stop or list does not break the host', async () => {
    const { id, commands } = await reviewing();
    const server = await commands.start(id, 'dev');
    commands.close();
    // Closed hosts tell no one, but the command still ends.
    await vi.waitFor(() =>
      expect(commands.stop(id, server.token).status).toBe('stopped'),
    );
    expect(() => commands.stop(id, server.token)).not.toThrow();
    await expect(commands.list(id)).rejects.toThrow(/shutting down/);
    await expect(commands.start(id, 'dev')).rejects.toThrow(/shutting down/);
  });
});
