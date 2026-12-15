import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addWorktree } from './git.ts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

describe('addWorktree after a quit in the middle of a checkout', () => {
  let tmp: string;
  let repo: string;
  let dir: string;
  let head: string;
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), 'ariadne-worktree-'));
    repo = join(tmp, 'repo');
    dir = join(tmp, 'copies', 'run-1');
    mkdirSync(repo);
    git(repo, 'init', '-q', '-b', 'main');
    git(repo, 'config', 'user.email', 'test@example.com');
    git(repo, 'config', 'user.name', 'Test');
    writeFileSync(join(repo, 'a.txt'), 'a');
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'first');
    head = git(repo, 'rev-parse', 'HEAD');
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  const copies = () =>
    git(repo, 'worktree', 'list', '--porcelain')
      .split('\n')
      .filter((line) => line.startsWith('worktree '));

  it('clears a folder Git never finished and makes the copy', async () => {
    // The quit came after the folder was made, before Git recorded it.
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'half.txt'), 'partial');
    await addWorktree(repo, dir, 'ariadne/one', head);
    expect(existsSync(join(dir, 'a.txt'))).toBe(true);
    expect(existsSync(join(dir, 'half.txt'))).toBe(false);
    expect(git(dir, 'branch', '--show-current')).toBe('ariadne/one');
    expect(copies()).toHaveLength(2);
  });

  it.each([true, false])(
    'clears a checkout killed mid-way, locked by Git (folder kept: %s)',
    async (keepFolder) => {
      await addWorktree(repo, dir, 'ariadne/one', head);
      // What Git leaves when it dies before the checkout completes.
      const lock = join(repo, '.git', 'worktrees', 'run-1', 'locked');
      writeFileSync(lock, 'initializing');
      rmSync(join(dir, 'a.txt'));
      if (!keepFolder) rmSync(dir, { recursive: true });
      await addWorktree(repo, dir, 'ariadne/one', head);
      expect(existsSync(join(dir, 'a.txt'))).toBe(true);
      expect(copies()).toHaveLength(2);
    },
  );

  it('adopts a copy Git finished before the quit', async () => {
    await addWorktree(repo, dir, 'ariadne/one', head);
    writeFileSync(join(dir, 'mine.txt'), 'kept');
    await addWorktree(repo, dir, 'ariadne/one', head);
    expect(existsSync(join(dir, 'mine.txt'))).toBe(true);
    expect(copies()).toHaveLength(2);
  });

  it('makes the copy again when its folder was deleted but Git still lists it', async () => {
    await addWorktree(repo, dir, 'ariadne/one', head);
    rmSync(dir, { recursive: true });
    await addWorktree(repo, dir, 'ariadne/one', head);
    expect(git(dir, 'branch', '--show-current')).toBe('ariadne/one');
    expect(copies()).toHaveLength(2);
  });
});
