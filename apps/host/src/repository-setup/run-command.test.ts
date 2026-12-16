import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runSetupCommand } from './run-command.ts';

/** A command that starts a daemon working in `folder`, prints its pid and ends. */
function daemonCommand(folder: string): string {
  const where = JSON.stringify(folder.replaceAll('\\', '/'));
  return `node -e "const d=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},8000)'],{stdio:'inherit',cwd:${where.replaceAll('"', '\\"')}});d.unref();console.log('up '+d.pid)"`;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Stops the daemon a test started, in case the product did not. */
function stopDaemon(output: string): void {
  try {
    process.kill(Number(output.split(' ')[1]));
  } catch {
    // Already stopped.
  }
}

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
  // pass the 5 s test limit.
  it('does not wait for a daemon the command left running', async () => {
    const result = await runSetupCommand(daemonCommand(folder), folder);
    stopDaemon(result.output);
    expect(result).toMatchObject({ ok: true, stopped: null });
    expect(result.output.startsWith('up ')).toBe(true);
  });

  // Windows can't remove a folder a running program is in (#1691).
  it('stops what the command left running, so its folder can be removed', async () => {
    const result = await runSetupCommand(daemonCommand(folder), folder);
    const pid = Number(result.output.split(' ')[1]);
    expect(result.ok).toBe(true);
    await vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 4000 });
    await rm(folder, { recursive: true });
    await expect(stat(folder)).rejects.toThrow();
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
