import {
  HOST_CONNECTION_FILE,
  HealthResponse,
  hostSubprotocols,
  type HostConnectionInfo,
} from '@ariadne/contracts';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { readConnectionFile } from '../token.ts';

/**
 * The smoke check of a packaged host (the Windows build): start it, and pass
 * only when the process is still running, has published its connection file
 * and answers `health`. A host that dies after creating its database (in a
 * migration, say) used to pass, because the check only looked for the file.
 */
export interface SmokeOptions {
  /**
   * The program that runs the host, and its arguments. It must be the host
   * process itself (not a `.cmd` or `npx` wrapper): the check only trusts a
   * `host.json` that names its pid.
   */
  command: string;
  args: readonly string[];
  /** Emptied first; the host keeps its workspace and connection file here. */
  dataDir: string;
  /** Added to this process's environment. */
  env?: Record<string, string>;
  /** How long the host may take to be ready. */
  timeoutMs?: number;
}

export type SmokeResult =
  | { ok: true; hostVersion: string; output: string }
  | { ok: false; reason: string; output: string };

const POLL_MS = 100;
/** Kept from the host's output for the failure report. */
const MAX_OUTPUT = 64 * 1024;
/** How long a `shutdown` may take before the host is killed. */
const STOP_MS = 10_000;

export async function smokeHost(options: SmokeOptions): Promise<SmokeResult> {
  rmSync(options.dataDir, { recursive: true, force: true });
  mkdirSync(options.dataDir, { recursive: true });
  const child = spawn(options.command, options.args, {
    env: {
      ...process.env,
      ARIADNE_DATA_DIR: options.dataDir,
      ARIADNE_HOST_PORT: '0',
      ARIADNE_MCP_PORT: '0',
      ...options.env,
    },
    // The IPC channel lets the check stop the host as the app does.
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  const output = collectOutput(child);
  const exit = exitOf(child);
  try {
    const ready = await waitUntilReady(
      child,
      exit,
      join(options.dataDir, HOST_CONNECTION_FILE),
      options.timeoutMs ?? 60_000,
    );
    if (typeof ready === 'string') {
      return { ok: false, reason: ready, output: output() };
    }
    const health = await askHealth(ready);
    if (typeof health === 'string') {
      return { ok: false, reason: health, output: output() };
    }
    if (child.exitCode !== null) {
      return {
        ok: false,
        reason: `The host exited with code ${child.exitCode} right after answering health.`,
        output: output(),
      };
    }
    return { ok: true, hostVersion: health.hostVersion, output: output() };
  } finally {
    await stop(child, exit);
  }
}

/** The connection the host published, or why it never did. */
async function waitUntilReady(
  child: ChildProcess,
  exit: Promise<string>,
  file: string,
  timeoutMs: number,
): Promise<HostConnectionInfo | string> {
  let exited: string | undefined;
  void exit.then((how) => (exited = how));
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (exited !== undefined) {
      return `The host ${exited} before it was ready.`;
    }
    const info = readConnectionFile(file);
    // A file from another process (a host left running) is not ours.
    if (info && info.pid === child.pid) return info;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return `The host published no ${HOST_CONNECTION_FILE} within ${timeoutMs / 1000} s.`;
}

/** The host's `health` answer, or why it gave none. */
function askHealth(info: HostConnectionInfo): Promise<HealthResponse | string> {
  return new Promise((resolve) => {
    const socket = new WebSocket(info.url, hostSubprotocols(info.token));
    let settled = false;
    const settle = (answer: HealthResponse | string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners('close');
      socket.close();
      resolve(answer);
    };
    const timer = setTimeout(
      () => settle('The host did not answer health within 10 s.'),
      10_000,
    );
    socket.on('error', (error) =>
      settle(`Could not reach the host at ${info.url}: ${error.message}`),
    );
    socket.on('close', () => settle('The host closed the connection.'));
    socket.once('open', () =>
      socket.send(JSON.stringify({ id: 'smoke', method: 'health' })),
    );
    socket.on('message', (data: Buffer) => {
      let message: unknown;
      try {
        message = JSON.parse(data.toString('utf8'));
      } catch {
        settle('The host answered with something other than JSON.');
        return;
      }
      if (!isObject(message) || message.id !== 'smoke') return;
      const health = HealthResponse.safeParse(message.result);
      settle(
        health.success
          ? health.data
          : `The host's health answer was not ok: ${JSON.stringify(message).slice(0, 500)}`,
      );
    });
  });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** How the process ended, as words: "exited with code 1". */
function exitOf(child: ChildProcess): Promise<string> {
  return new Promise((resolve) => {
    child.once('error', (error) =>
      resolve(`could not start (${error.message})`),
    );
    // 'close', not 'exit': the host's last lines are read by then.
    child.once('close', (code, signal) =>
      resolve(
        code === null ? `was stopped by ${signal}` : `exited with code ${code}`,
      ),
    );
  });
}

/** The host's output so far, stdout and stderr together, capped. */
function collectOutput(child: ChildProcess): () => string {
  let text = '';
  const add = (chunk: Buffer): void => {
    text += chunk.toString('utf8');
    if (text.length > MAX_OUTPUT) text = text.slice(-MAX_OUTPUT);
  };
  child.stdout?.on('data', add);
  child.stderr?.on('data', add);
  return () => text;
}

/**
 * Asks the host to shut down as the app does, then kills it if it is still
 * running (on Windows with every process it started): a check never leaves
 * a host behind.
 */
async function stop(child: ChildProcess, exit: Promise<string>): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (child.pid === undefined) return;
  if (child.connected) child.send({ type: 'shutdown' }, () => undefined);
  const stopped = await Promise.race([
    exit.then(() => true),
    new Promise<false>((resolve) =>
      setTimeout(() => resolve(false), STOP_MS).unref(),
    ),
  ]);
  if (stopped) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
  } else {
    child.kill('SIGKILL');
  }
  // A process the host started may hold its output open after it died.
  await Promise.race([
    exit,
    new Promise((resolve) => setTimeout(resolve, STOP_MS).unref()),
  ]);
}
