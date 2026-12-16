import { MAX_SETUP_OUTPUT_CHARS, type SetupResult } from '@ariadne/contracts';
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { gitEnv } from '../git.ts';
import { killTree } from '../process-tree.ts';
import { jobLauncher } from './windows-job.ts';

/** Longest a setup command may run: a cold install of a big repository fits. */
const SETUP_TIMEOUT_MS = 10 * 60_000;

/** Why a setup command stopped before it could finish. */
export type SetupStop = 'cancelled' | 'timeout';

export interface SetupRunOptions {
  /** Stops the command and everything it started. */
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
}

/**
 * Runs `command` through the computer's shell in `cwd` and answers how it
 * ended with the end of what it printed. Its input is closed, and on macOS
 * and Linux it has a session of its own, so nothing it starts can ask on a
 * terminal. When it ends, so does every program it left running (a build
 * daemon, a dev database): on Windows one keeps the run's copy from being
 * removed, and on every system they would pile up, one per run.
 *
 * It never rejects: a command that can't start or that stops
 * reads as a failure with the reason in its output.
 */
export function runSetupCommand(
  command: string,
  cwd: string,
  { signal, timeoutMs = SETUP_TIMEOUT_MS }: SetupRunOptions = {},
): Promise<SetupResult & { stopped: SetupStop | null }> {
  return new Promise((resolve) => {
    let output = '';
    let stopped: SetupStop | null = null;
    let done = false;
    const unix = process.platform !== 'win32';
    // On Windows the command starts inside a job object, so what it leaves
    // ends with it; without PowerShell it runs in the plain shell.
    const launcher = unix ? null : jobLauncher(command);
    const base = {
      cwd,
      env: gitEnv(launcher?.env),
      stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: unix,
    };
    const child: ChildProcessByStdio<null, Readable, Readable> = launcher
      ? spawn(launcher.file, launcher.args, base)
      : spawn(command, { ...base, shell: true });
    const stop = (why: SetupStop) => {
      stopped ??= why;
      killTree(child.pid, unix, () => child.kill('SIGKILL'));
    };
    const timer = setTimeout(() => stop('timeout'), timeoutMs);
    timer.unref();
    const onAbort = () => stop('cancelled');
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    const take = (text: string) => {
      output = (output + text).slice(-MAX_SETUP_OUTPUT_CHARS);
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    const end = (ok: boolean, extra = '') => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const why =
        stopped === 'timeout'
          ? `\nStopped after ${Math.round(timeoutMs / 60_000)} minutes.`
          : stopped === 'cancelled'
            ? '\nStopped.'
            : '';
      resolve({
        command,
        ok: ok && stopped === null,
        output: `${output}${extra}${why}`.trim().slice(-MAX_SETUP_OUTPUT_CHARS),
        stopped,
      });
    };
    child.on('error', (error) => end(false, `\n${error.message}`));
    child.on('close', (code) => end(code === 0));
    // A daemon the command started can hold the pipes open for ever: once
    // the command itself is over, its output gets a moment more.
    child.on('exit', (code) => {
      // On Windows the launcher's job ends what is left as it exits.
      if (unix) killTree(child.pid, true, () => undefined);
      setTimeout(() => end(code === 0), 1000).unref();
    });
  });
}
