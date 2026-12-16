import {
  SignInProgress,
  type ConnectionId,
  type SignIn,
} from '@ariadne/contracts';
import { mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { IPty } from 'node-pty';
import type { AcpAccess } from '../acp/acp-access.ts';
import {
  geminiAuth,
  geminiSignInProblem,
  signInWords,
} from '../acp/gemini-settings.ts';
import { RpcError } from '../rpc.ts';
import type { Env } from './sign-in-folder.ts';

const UNKNOWN_SCREEN =
  "Ariadne couldn't recognise Gemini CLI's sign-in screen. Copy the command and choose Sign in with Google in a terminal.";
const SCREEN_MS = 15_000;
const WAIT_MS = 10 * 60_000;

/** Only pass on a complete Google OAuth link. The menu also prints a privacy link. */
function googlePage(screen: string): string | undefined {
  const match =
    /https:\/\/accounts\.google\.com\/o\/oauth2\/(?:v2\/)?auth\?[^\s]+(?=\s)/.exec(
      screen,
    );
  if (!match) return;
  const parsed = SignInProgress.shape.url.safeParse(match[0]);
  return parsed.data ?? undefined;
}

/**
 * Gemini CLI 0.74 prompts twice in browser mode. Without a browser it
 * switches to readline instead. Never broadcast the terminal (it echoes
 * the code), or type into anything except those specific prompts.
 */
export class GeminiSignIn {
  progress: SignIn;
  readonly #emit: (event: SignIn) => void;
  readonly #screenMs: number;
  #child?: IPty;
  #timer?: NodeJS.Timeout;
  #poll?: NodeJS.Timeout;
  #screen = '';
  #selected = false;
  #confirmed = false;

  constructor(
    id: ConnectionId,
    emit: (event: SignIn) => void,
    screenMs = SCREEN_MS,
  ) {
    this.#screenMs = screenMs;
    this.progress = {
      id,
      state: 'waiting',
      text: '',
      url: null,
      takesCode: false,
    };
    this.#emit = emit;
  }

  async start(
    access: Pick<AcpAccess, 'env' | 'find'>,
    overlay: Env,
  ): Promise<void> {
    this.#deadline(this.#screenMs, UNKNOWN_SCREEN);
    let cwd: string | undefined;
    try {
      const program = await access.find();
      if (!program)
        return this.#end(
          'failed',
          'Gemini CLI is not installed on this computer.',
        );
      // Skip trust only in a new, empty directory, never in the user's workspace.
      cwd = await mkdtemp(join(tmpdir(), 'ariadne-google-'));
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries({ ...access.env, ...overlay }))
        if (value !== undefined) env[key] = value;
      // A first Google login restarts Gemini to continue in the new mode.
      delete env['GEMINI_CLI_NO_RELAUNCH'];
      // Keychain storage leaves no login file for the row and this poll to see,
      // so the default row clears an inherited setting as added connections do.
      delete env['GEMINI_FORCE_ENCRYPTED_FILE_STORAGE'];
      const where = { cwd, home: homedir(), env };
      const { selected, enforced } = await geminiAuth(where);
      for (const method of [selected, enforced]) {
        if (method === undefined) continue;
        const problem = signInWords(method, undefined);
        if (problem) return this.#end('failed', problem);
      }
      if (!(await geminiSignInProblem(where))) return this.#end('done');
      const pty = await import('node-pty');
      if (!this.#waiting()) return;
      const child = pty.spawn(
        program.command,
        [...program.args, '--skip-trust'],
        {
          cwd,
          env,
          name: 'xterm-256color',
          cols: 1200,
          rows: 40,
        },
      );
      this.#child = child;
      child.onData((data) => this.#read(data));
      await new Promise<void>((resolve) => {
        child.onExit(() => resolve());
        void this.#check(where);
      });
      if (this.#waiting()) {
        const problem = await geminiSignInProblem(where);
        if (problem)
          this.#end(
            'failed',
            'Gemini CLI closed before saving a Google login. Try signing in again.',
          );
        else this.#end('done');
      }
    } catch {
      this.#end(
        'failed',
        "Ariadne couldn't run Gemini CLI's sign-in. Try the command in a terminal.",
      );
    } finally {
      if (cwd)
        await rm(cwd, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  #waiting(): boolean {
    return this.progress.state === 'waiting';
  }

  code(code: string): void {
    if (!this.progress.takesCode || !this.#child)
      throw new RpcError(
        'bad_request',
        'Gemini CLI is not waiting for a code.',
      );
    this.progress = { ...this.progress, takesCode: false };
    this.#screen = '';
    this.#child.write(code + '\r');
    this.#emit(this.progress);
  }

  stop(): void {
    this.#end('stopped');
  }

  #read(data: string): void {
    if (!this.#waiting() || this.progress.takesCode) return;
    this.#screen = (this.#screen + data).slice(-32_000);
    const screen = stripVTControlCharacters(this.#screen).replaceAll('│', ' ');
    if (
      !this.#selected &&
      /●\s*1\.\s+Sign\s+in\s+with\s+Google\s/.test(screen)
    ) {
      this.#selected = true;
      this.#enter();
      return;
    }
    if (
      !this.#confirmed &&
      /Opening authentication page in your browser\.\s+Do you want to continue\?\s+●\s*1\.\s+Yes\s/.test(
        screen,
      )
    ) {
      this.#confirmed = true;
      this.#enter();
      return;
    }
    const url = googlePage(screen);
    if (!url) return;
    const takesCode = screen.includes('Enter the authorization code:');
    if (this.progress.url === url && this.progress.takesCode === takesCode)
      return;
    this.#deadline(
      WAIT_MS,
      'The sign-in timed out. Sign in again when you are ready.',
    );
    this.progress = { ...this.progress, url, takesCode };
    this.#emit(this.progress);
  }

  #enter(): void {
    this.#screen = '';
    this.#child?.write('\r');
    this.#deadline(this.#screenMs, UNKNOWN_SCREEN);
  }

  /** Gemini stays open after login. Check the same settings and file metadata as the row. */
  async #check(
    where: Parameters<typeof geminiSignInProblem>[0],
  ): Promise<void> {
    const problem = await geminiSignInProblem(where);
    if (!this.#waiting()) return;
    if (!problem) return this.#end('done');
    this.#poll = setTimeout(() => void this.#check(where), 500);
  }

  #deadline(ms: number, text: string): void {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#end('failed', text), ms);
  }

  #end(state: 'done' | 'stopped' | 'failed', text = ''): void {
    if (!this.#waiting()) return;
    clearTimeout(this.#timer);
    clearTimeout(this.#poll);
    this.progress = {
      ...this.progress,
      state,
      text,
      url: null,
      takesCode: false,
    };
    try {
      this.#child?.kill();
    } catch {
      // The terminal already closed.
    }
    this.#emit(this.progress);
  }
}
