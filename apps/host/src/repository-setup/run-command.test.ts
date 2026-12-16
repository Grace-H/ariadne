import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runSetupCommand } from './run-command.ts';

describe('runSetupCommand', () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'setup-'));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('runs in the folder and answers what it printed', async () => {
    const result = await runSetupCommand(
      "node -e \"require('fs').writeFileSync('made.txt','x');console.log('hello')\"",
      folder,
    );
    expect(result).toMatchObject({ ok: true, stopped: null });
    expect(result.output).toBe('hello');
    expect(await readFile(join(folder, 'made.txt'), 'utf8')).toBe('x');
  });

  // The daemon lives 8 s, holding the output pipes; a wait for it would
  // pass the 5 s test limit. It runs in the temp folder, since Windows
  // can't remove a folder a running program is in, and stops at the end.
  it('does not wait for a daemon the command left running', async () => {
    const result = await runSetupCommand(
      `node -e "const d=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},8000)'],{stdio:'inherit',detached:true,cwd:require('os').tmpdir()});d.unref();console.log('up '+d.pid)"`,
      folder,
    );
    const [said, pid] = result.output.split(' ');
    process.kill(Number(pid));
    expect(result).toMatchObject({ ok: true, stopped: null });
    expect(said).toBe('up');
  });

  it('fails with the output, errors included, when the command exits with an error', async () => {
    const result = await runSetupCommand(
      'node -e "console.log(1);console.error(\'broke\');process.exit(3)"',
      folder,
    );
    expect(result.ok).toBe(false);
    expect(result.output).toContain('broke');
    expect(result.stopped).toBeNull();
  });

  it('fails when the command does not exist', async () => {
    const result = await runSetupCommand('no-such-program-ariadne', folder);
    expect(result.ok).toBe(false);
    expect(result.output).not.toBe('');
  });

  it('keeps only the end of a long output', async () => {
    const result = await runSetupCommand(
      "node -e \"process.stdout.write('a'.repeat(30000)+'END')\"",
      folder,
    );
    expect(result.output.length).toBeLessThanOrEqual(20_000);
    expect(result.output.endsWith('END')).toBe(true);
  });

  it('stops a command that runs out of time', async () => {
    const result = await runSetupCommand(
      'node -e "setTimeout(()=>{},60000)"',
      folder,
      { timeoutMs: 200 },
    );
    expect(result).toMatchObject({ ok: false, stopped: 'timeout' });
    expect(result.output).toContain('Stopped after');
  });

  it('stops a command when asked to', async () => {
    const stop = new AbortController();
    const running = runSetupCommand(
      'node -e "setTimeout(()=>{},60000)"',
      folder,
      { signal: stop.signal },
    );
    setTimeout(() => stop.abort(), 100);
    expect(await running).toMatchObject({ ok: false, stopped: 'cancelled' });
  });

  it('stops at once when already asked to', async () => {
    const stop = new AbortController();
    stop.abort();
    const result = await runSetupCommand('node -e "1"', folder, {
      signal: stop.signal,
    });
    expect(result.ok).toBe(false);
  });
});
