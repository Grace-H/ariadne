import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyCandidates, copyIntoRunCopy } from './copy-files.ts';

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { cwd, encoding: 'utf8' },
  );

describe('copying ignored files into a run copy', () => {
  let root: string;
  let copy: string;
  beforeEach(() => {
    const base = mkdtempSync(join(tmpdir(), 'copy-files-'));
    root = join(base, 'repo');
    copy = join(base, 'copy');
    mkdirSync(root);
    mkdirSync(copy);
    git(root, 'init', '-q', '-b', 'main');
    writeFileSync(join(root, '.gitignore'), '.env*\nsecrets/\nbig.bin\n');
    writeFileSync(join(root, 'tracked.txt'), 'in git\n');
    git(root, 'add', '.');
    git(root, 'commit', '-q', '-m', 'Start');
    writeFileSync(join(root, '.env'), 'KEY=1\n');
    writeFileSync(join(root, '.env.local'), 'KEY=2\n');
    mkdirSync(join(root, 'secrets'));
    writeFileSync(join(root, 'secrets', 'token'), 'abc');
  });
  afterEach(() => rmSync(join(root, '..'), { recursive: true, force: true }));

  it('copies the ignored files asked for, into the same place', async () => {
    const done = await copyIntoRunCopy(root, copy, ['.env', 'secrets/token']);
    expect(done.copied).toEqual(['.env', 'secrets/token']);
    expect(readFileSync(join(copy, '.env'), 'utf8')).toBe('KEY=1\n');
    expect(readFileSync(join(copy, 'secrets', 'token'), 'utf8')).toBe('abc');
  });

  it('leaves out a file Git tracks, one that is missing and one that is too big', async () => {
    writeFileSync(join(root, 'big.bin'), Buffer.alloc(1_000_001));
    const done = await copyIntoRunCopy(root, copy, [
      'tracked.txt',
      '.env.production',
      'big.bin',
    ]);
    expect(done.copied).toEqual([]);
    expect(done.skipped.map((each) => each.path)).toEqual([
      'tracked.txt',
      '.env.production',
      'big.bin',
    ]);
    expect(existsSync(join(copy, 'tracked.txt'))).toBe(false);
  });

  it('refuses paths that leave the repository', async () => {
    writeFileSync(join(root, '..', 'outside.txt'), 'no');
    const done = await copyIntoRunCopy(root, copy, [
      '../outside.txt',
      '/etc/passwd',
      '.git/config',
    ]);
    expect(done.copied).toEqual([]);
    expect(done.skipped).toHaveLength(3);
    expect(existsSync(join(copy, '.git'))).toBe(false);
  });

  it('never follows a link out of the copy', async () => {
    if (process.platform === 'win32') return;
    const elsewhere = mkdtempSync(join(tmpdir(), 'elsewhere-'));
    try {
      // The copy tracks `secrets` as a link to a folder outside it.
      symlinkSync(elsewhere, join(copy, 'secrets'));
      const done = await copyIntoRunCopy(root, copy, ['secrets/token']);
      expect(done.copied).toEqual([]);
      expect(existsSync(join(elsewhere, 'token'))).toBe(false);
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it('offers the ignored local settings files of the top folder', async () => {
    expect(await copyCandidates(root, [])).toEqual(['.env', '.env.local']);
    expect(await copyCandidates(root, ['.env'])).toEqual(['.env.local']);
  });

  it('does not offer a file Git does not ignore', async () => {
    writeFileSync(join(root, '.npmrc'), 'x');
    expect(await copyCandidates(root, [])).not.toContain('.npmrc');
  });
});
