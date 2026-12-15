import { ReviewScript, toReview, type ReviewOutput } from '@ariadne/contracts';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { delimiter, join, relative } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { gitAs, gitEnv } from '../../git.ts';
import { killTree } from '../../process-tree.ts';
import { isInside } from '../../projects.ts';
import { copyRoot } from '../git/working-copy.ts';
import type { RunRecords, RunRow } from '../records/records.ts';
import { RunError } from '../run-error.ts';

const manifest = z.object({ scripts: z.record(z.string(), z.unknown()) });
export const OUTPUT_LIMIT = 32_768;
/** How many finished commands' output the host keeps, oldest dropped first. */
export const KEPT_OUTPUTS = 24;

/** Variables that carry credentials, which a project's command does not get. */
const SECRET_NAME =
  /(^|_)(TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|API_?KEY)($|_)|^(ANTHROPIC|OPENAI|GEMINI|GOOGLE_API)_/i;

/** The host's environment for a project command, less what holds a secret. */
export function commandEnv(): NodeJS.ProcessEnv {
  const env = gitEnv();
  for (const key of Object.keys(env))
    if (SECRET_NAME.test(key)) delete env[key];
  return env;
}

/** Drops the oldest kept output that no command is running for, once full. */
export function forgetOldest<T>(
  kept: Map<string, T>,
  running: { has(id: string): boolean },
): void {
  if (kept.size < KEPT_OUTPUTS) return;
  for (const key of kept.keys()) {
    if (!running.has(key)) {
      kept.delete(key);
      return;
    }
  }
}

/** Read the immutable starting commit, never the agent's checkout or tool log. */
async function scriptsFor(row: RunRow): Promise<ReviewScript[]> {
  if (!row.baseCommit || !/^[a-f0-9]{40,64}$/.test(row.baseCommit)) return [];
  const text = await gitAs(
    {},
    row.folder,
    '--no-replace-objects',
    'cat-file',
    'blob',
    row.baseCommit + ':./package.json',
  ).catch(() => '');
  if (!text || text.length > 512_000) return [];
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const parsed = manifest.safeParse(data);
  if (!parsed.success) return [];
  const scripts: ReviewScript[] = [];
  for (const [name, command] of Object.entries(parsed.data.scripts)) {
    const script = ReviewScript.safeParse({ name, command });
    if (
      script.success &&
      script.data.command.trim() &&
      !script.data.command.includes('\0')
    )
      scripts.push(script.data);
    if (scripts.length === 100) break;
  }
  return scripts;
}

interface Options {
  records: RunRecords;
  worktrees: string | undefined;
  check(row: RunRow): Promise<void>;
  busy(id: string): boolean;
}

export class ReviewCommands {
  readonly #options: Options;
  readonly #active = new Map<string, () => void>();
  readonly #last = new Map<string, ReviewOutput>();
  #closed = false;
  changed?: (id: string, last: ReviewOutput) => void;

  constructor(options: Options) {
    this.#options = options;
  }

  requireIdle(id: string): void {
    if (this.#active.has(id))
      throw new RunError('Stop the project command in Changes first.');
  }

  #ready(id: string) {
    if (this.#closed) throw new RunError('The host is shutting down.');
    const row = this.#options.records.require(id);
    if (!toReview(row) || !row.worktree || this.#options.busy(id))
      throw new RunError('Open a run waiting for review with a working copy.');
    return row;
  }

  async list(id: string) {
    const row = this.#ready(id);
    const scripts = await scriptsFor(row);
    return { scripts, last: this.#last.get(id) ?? null };
  }

  async start(id: string, name: string) {
    this.requireIdle(id);
    const row = this.#ready(id);
    await this.#options.check(row);
    await copyRoot(row, this.#options.worktrees);
    const tree = await realpath(row.worktree!);
    const cwd = await realpath(row.workdir ?? row.worktree!);
    if (
      !isInside(cwd, tree) ||
      relative(tree, cwd) !==
        relative(row.worktree!, row.workdir ?? row.worktree!)
    )
      throw new RunError('Check the working copy’s project folder.');
    const script = (await scriptsFor(row)).find((item) => item.name === name);
    if (!script) throw new RunError('Choose a project script from the menu.');
    // A reply, removal or second start could have won during the file reads.
    const now = this.#ready(id);
    if (now.endedAt !== row.endedAt || now.worktree !== row.worktree)
      throw new RunError('The run changed. Open Changes again.');
    this.requireIdle(id);
    if (this.#active.size >= 8)
      throw new RunError('Stop another project command first.');
    return this.#launch(id, script, cwd, tree);
  }

  #launch(id: string, script: ReviewScript, cwd: string, tree: string) {
    const unix = process.platform !== 'win32';
    const env = commandEnv();
    const bins = [
      join(cwd, 'node_modules', '.bin'),
      join(tree, 'node_modules', '.bin'),
    ];
    env['PATH'] = [...new Set(bins), process.env['PATH']].join(delimiter);
    // Run exactly the listed body. npm run would reread agent edits and hooks.
    const child = spawn(script.command, {
      cwd,
      env,
      shell: true,
      detached: unix,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let last: ReviewOutput = {
      token: randomUUID(),
      name: script.name,
      output: '',
      status: 'running',
      message: 'Running',
    };
    let timer: NodeJS.Timeout | undefined;
    const publish = () => {
      clearTimeout(timer);
      timer = undefined;
      this.#last.set(id, last);
      if (!this.#closed) this.changed?.(id, last);
    };
    this.#last.delete(id);
    forgetOldest(this.#last, this.#active);
    this.#active.set(id, () => {
      if (last.status === 'stopping') return;
      last = { ...last, status: 'stopping', message: 'Stopping…' };
      killTree(child.pid, unix, () => child.kill());
      publish();
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk: string) => {
        const text = last.output + stripVTControlCharacters(chunk);
        const output =
          text.length > OUTPUT_LIMIT ? '…\n' + text.slice(-OUTPUT_LIMIT) : text;
        last = { ...last, output };
        timer ??= setTimeout(publish, 100);
      });
    }
    let failure: string | undefined;
    child.on('error', (error) => {
      failure = error.message;
    });
    child.once('close', (code, signal) => {
      this.#active.delete(id);
      const stopped = last.status === 'stopping';
      const status = stopped ? 'stopped' : code === 0 ? 'passed' : 'failed';
      const message = stopped
        ? 'Stopped'
        : (failure ??
          (signal ? 'Ended by ' + signal : 'Exit code ' + String(code)));
      last = { ...last, status, message };
      publish();
    });
    publish();
    return last;
  }

  stop(id: string, token: string) {
    const last = this.#last.get(id);
    if (last?.token !== token)
      throw new RunError('This command is no longer current.');
    this.#active.get(id)?.();
    return this.#last.get(id)!;
  }

  close() {
    this.#closed = true;
    for (const stop of this.#active.values()) stop();
  }
}
