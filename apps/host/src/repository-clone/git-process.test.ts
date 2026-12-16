import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { startGit } from './git-process.ts';

/** A stand-in for Git: `node -e code`, so it runs the same on every system. */
const run = (code: string, onLine: (line: string) => void = () => {}) =>
  startGit(['-e', code], {
    program: process.execPath,
    cwd: tmpdir(),
    overlay: {},
    onLine,
  });

describe('startGit', () => {
  it('passes on each line and ends with the exit code', async () => {
    const lines: string[] = [];
    const git = run("console.log('one');console.error('two')", (line) =>
      lines.push(line),
    );
    expect(await git.ended).toMatchObject({ code: 0 });
    expect(lines.sort()).toEqual(['one', 'two']);
  });

  // The program it leaves lives 8 s and holds the output pipes; a wait for
  // it would pass the 5 s test limit, and a cancel would hang (#1690).
  it(
    'ends once Git exits, even when a program it started holds the output',
    {
      timeout: 5_000,
    },
    async () => {
      const git = run(
        "const d=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},8000)'],{stdio:'inherit',detached:true});d.unref();console.log(d.pid)",
      );
      const { code, output } = await git.ended;
      process.kill(Number(output.trim()));
      expect(code).toBe(0);
    },
  );

  it('stops what it runs', async () => {
    const git = run('setTimeout(()=>{},60000)');
    setTimeout(() => git.stop(), 100);
    expect((await git.ended).code).not.toBe(0);
  });
});
