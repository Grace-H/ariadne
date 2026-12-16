import {
  CONNECTION_DEFAULT_NAMES,
  connectionHarness,
  type ConnectionId,
  type SignIn,
} from '@ariadne/contracts';
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import type { AcpAccess } from '../acp/acp-access.ts';
import { copilotSignInProblem } from '../acp/copilot-settings.ts';
import { forSettings } from './connection-status.ts';
import { GeminiSignIn } from './gemini-sign-in.ts';
import { RpcError } from '../rpc.ts';
import { cleanOutput } from '../tool-install/install-run.ts';
import {
  connectionEnv,
  type ConnectionFinder,
  type Env,
} from './sign-in-folder.ts';
import { SignInRunner } from './sign-in-runner.ts';

/**
 * Settings starts each tool in its own sign-in folder. Claude Code, Codex
 * and Copilot CLI have login commands. Gemini needs its interactive Google
 * menu. Never call ACP authenticate or supply an API key.
 */

/** Tools with separate sign-in and sign-out commands. */
type SignInTool = 'claude' | 'codex';

const SIGN_IN_ARGS: Record<SignInTool, string[]> = {
  claude: ['auth', 'login', '--claudeai'],
  codex: ['login'],
};

export const SIGN_OUT_ARGS: Record<SignInTool, string[]> = {
  claude: ['auth', 'logout'],
  codex: ['logout'],
};

/**
 * Longest a sign-out may take. Under the app's 10 seconds per call, so a
 * slow one answers with why instead of timing out in the window.
 */
const SIGN_OUT_TIMEOUT_MS = 8_000;

/** How the host finds each tool: the real ones, or stand-ins in tests. */
export type SignInPrograms = Record<
  SignInTool,
  {
    path: () => Promise<string | undefined>;
    /** The host's environment for the tool, without API keys. */
    env: Env;
  }
> & { copilot: Pick<AcpAccess, 'find' | 'env' | 'home'> };

export interface SignInsOptions {
  programs: SignInPrograms;
  gemini: Pick<AcpAccess, 'env' | 'find'>;
  connections: ConnectionFinder;
  /** Gets every change to a running sign-in. */
  emit: (signIn: SignIn) => void;
  timeoutMs?: number;
}

/** The program and environment a connection's tool starts with. */
interface Started {
  tool: SignInTool;
  path: string;
  env: Env;
}

/** Each connection's running sign-in, at most one per connection. */
export class SignIns {
  readonly #google = new Map<ConnectionId, GeminiSignIn>();
  readonly #options: SignInsOptions;
  readonly #runner: SignInRunner<ConnectionId>;

  constructor(options: SignInsOptions) {
    this.#options = options;
    this.#runner = new SignInRunner({
      emit: options.emit,
      timeoutMs: options.timeoutMs,
    });
  }

  /** Starts `id`'s sign-in, or answers with the one already running. */
  async start(id: ConnectionId): Promise<SignIn> {
    if (connectionHarness(id) === 'gemini') {
      const current = this.#google.get(id);
      if (current) return current.progress;
      const session = new GeminiSignIn(
        id,
        (progress) => {
          if (progress.state !== 'waiting') this.#google.delete(id);
          this.#options.emit(progress);
        },
        this.#options.timeoutMs,
      );
      const overlay = this.#overlay(id);
      this.#google.set(id, session);
      void session.start(this.#options.gemini, overlay).catch(() => {
        session.stop();
      });
      return session.progress;
    }
    const running = this.#runner.current(id);
    if (running) return running;
    if (connectionHarness(id) === 'copilot') return this.#copilot(id);
    const { tool, path, env } = await this.#program(id);
    return this.#runner.start(id, {
      name: CONNECTION_DEFAULT_NAMES[tool],
      path,
      args: SIGN_IN_ARGS[tool],
      env,
      takesCode: tool === 'claude',
    });
  }

  async #copilot(id: ConnectionId): Promise<SignIn> {
    const { find, env, home } = this.#options.programs.copilot;
    const program = await find();
    if (!program)
      throw new RpcError(
        'bad_request',
        'Copilot CLI is not installed on this computer.',
      );
    const overlay = this.#overlay(id);
    const folderEnv = { ...env, ...overlay };
    const problem = await copilotSignInProblem({
      home: home ?? homedir(),
      env: folderEnv,
    });
    if (problem) throw new RpcError('bad_request', forSettings(problem));
    // Removal may have finished while the providers file was checked.
    this.#overlay(id);
    return this.#runner.start(id, {
      name: CONNECTION_DEFAULT_NAMES.copilot,
      path: program.command,
      args: [...program.args, 'login'],
      env: folderEnv,
      takesCode: false,
    });
  }

  /** Passes a code from the sign-in page on to `id`'s running sign-in. */
  code(id: ConnectionId, code: string): void {
    const session = this.#google.get(id);
    if (session) return session.code(code);
    this.#runner.code(id, code);
  }

  /** Stops `id`'s running sign-in, if one runs. */
  stop(id: ConnectionId): void {
    this.#google.get(id)?.stop();
    this.#runner.stop(id);
  }

  /**
   * Signs `id` out with its tool's own command, after stopping a sign-in
   * that runs for it. Answers with why it failed, if it did.
   */
  async signOut(id: ConnectionId): Promise<void> {
    if (connectionHarness(id) === 'copilot')
      throw new RpcError(
        'bad_request',
        'Copilot CLI has no sign-out command Ariadne can run. Use /logout in Copilot CLI.',
      );
    if (connectionHarness(id) === 'gemini')
      throw new RpcError('bad_request', 'Use /auth in Gemini CLI to sign out.');
    this.stop(id);
    const { tool, path, env } = await this.#program(id);
    const failure = await runSignOut(path, SIGN_OUT_ARGS[tool], env);
    if (failure)
      throw new RpcError(
        'bad_request',
        `${CONNECTION_DEFAULT_NAMES[tool]} could not sign out: ${failure}`,
      );
  }

  /** Stops every running sign-in: the host is closing. */
  close(): void {
    for (const session of this.#google.values()) session.stop();
    this.#runner.close();
  }

  #overlay(id: ConnectionId): Env {
    const overlay = connectionEnv(this.#options.connections, id);
    if (!overlay)
      throw new RpcError('bad_request', 'That connection was removed.');
    return overlay;
  }

  /** The tool for `id`, found, with the connection's sign-in folder set. */
  async #program(id: ConnectionId): Promise<Started> {
    const harness = connectionHarness(id);
    if (harness !== 'claude' && harness !== 'codex')
      throw new RpcError(
        'bad_request',
        `Ariadne can't sign ${CONNECTION_DEFAULT_NAMES[harness]} in or out itself. Use the command in its row.`,
      );
    const overlay = this.#overlay(id);
    const program = this.#options.programs[harness];
    const path = await program.path();
    if (!path)
      throw new RpcError(
        'bad_request',
        `${CONNECTION_DEFAULT_NAMES[harness]} is not installed on this computer.`,
      );
    return { tool: harness, path, env: { ...program.env, ...overlay } };
  }
}

/**
 * Runs a tool's own sign-out with `env`. Answers with why it failed, or
 * undefined once it worked.
 */
export function runSignOut(
  path: string,
  args: readonly string[],
  env: Env,
  timeoutMs = SIGN_OUT_TIMEOUT_MS,
): Promise<string | undefined> {
  return new Promise((done) => {
    execFile(
      path,
      [...args],
      { env, timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 },
      (error, stdout, stderr) => {
        if (!error) return done(undefined);
        const said = cleanOutput(`${stderr}\n${stdout}`).trim();
        done(
          (error.killed ? 'it did not answer in time.' : said) || error.message,
        );
      },
    );
  });
}
