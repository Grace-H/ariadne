import {
  ConnectionMethods,
  type AddedConnection,
  type SignIn,
} from '@ariadne/contracts';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { acpEnv, COPILOT_CLI } from '../acp/acp-agents.ts';
import { runSignOut, SignIns, type SignInPrograms } from './sign-ins.ts';
import { signInPage } from './sign-in-runner.ts';

describe('signInPage', () => {
  it('finds the first https address the tool printed', () => {
    expect(
      signInPage(
        'Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL:\n\nhttps://auth.openai.com/oauth/authorize?response_type=code&state=x\n',
      ),
    ).toBe(
      'https://auth.openai.com/oauth/authorize?response_type=code&state=x',
    );
  });

  it('skips what is too long or not an address', () => {
    expect(signInPage(`https://${'a'.repeat(5000)}`)).toBeNull();
    expect(signInPage('visit http://example.com')).toBeNull();
    expect(signInPage(`https://${'a'.repeat(5000)} https://ok.example/x`)).toBe(
      'https://ok.example/x',
    );
    expect(signInPage('nothing here')).toBeNull();
  });
});

describe('connections.signInCode', () => {
  it('takes a code on one line only', () => {
    const params = ConnectionMethods['connections.signInCode'].params;
    expect(params.parse({ id: 'claude', code: ' abc#def ' }).code).toBe(
      'abc#def',
    );
    expect(params.safeParse({ id: 'claude', code: 'a\nb' }).success).toBe(
      false,
    );
  });
});

describe('Copilot sign-in', () => {
  it('uses the CLI launcher and each home separately, without inherited credentials', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'copilot-login-'));
    const script = join(dir, 'stand-in.cjs');
    const personal = join(dir, 'personal');
    const work: AddedConnection = {
      id: 'copilot-abcd1234',
      harness: 'copilot',
      folder: join(dir, 'work'),
      name: 'Work',
      own: true,
    };
    mkdirSync(personal);
    mkdirSync(work.folder);
    writeFileSync(
      script,
      `
      const fs=require('node:fs');
      const path=require('node:path');
      const file=path.join(process.env.COPILOT_HOME,'mock-account');
      if(process.argv[2]!=='login' || fs.existsSync(file) ||
        ['GH_TOKEN','GITHUB_TOKEN','COPILOT_GITHUB_TOKEN','COPILOT_PROVIDER_TYPE'].some(k=>k in process.env)) process.exit(1);
      console.log('Enter code ABCD-1234 at https://github.com/login/device');
      const user=path.basename(process.env.COPILOT_HOME);
      fs.writeFileSync(file, user);
      console.log('Logged in as @'+user);
    `,
    );
    const events: SignIn[] = [];
    const signIns = new SignIns({
      gemini: { env: {}, find: () => Promise.resolve(undefined) },
      connections: { find: (id) => (id === work.id ? work : undefined) },
      programs: {
        claude: { path: () => Promise.resolve(undefined), env: {} },
        codex: { path: () => Promise.resolve(undefined), env: {} },
        copilot: {
          find: () =>
            Promise.resolve({ command: process.execPath, args: [script] }),
          env: acpEnv(
            {
              COPILOT_HOME: personal,
              GH_TOKEN: 'blocked',
              GITHUB_TOKEN: 'blocked',
              COPILOT_GITHUB_TOKEN: 'blocked',
              COPILOT_PROVIDER_TYPE: 'blocked',
            },
            COPILOT_CLI,
          ),
        },
      },
      emit: (event) => events.push(event),
    });
    try {
      for (const id of ['copilot', work.id] as const) {
        expect((await signIns.start(id)).takesCode).toBe(false);
        await vi.waitFor(() =>
          expect(events.at(-1)).toMatchObject({
            id,
            state: 'done',
            url: 'https://github.com/login/device',
          }),
        );
      }
      expect(readFileSync(join(personal, 'mock-account'), 'utf8')).toBe(
        'personal',
      );
      expect(readFileSync(join(work.folder, 'mock-account'), 'utf8')).toBe(
        'work',
      );
      await expect(signIns.signOut(work.id)).rejects.toThrow(
        /no sign-out command/,
      );
      for (const [id, folder] of [
        ['copilot', personal],
        [work.id, work.folder],
      ] as const) {
        writeFileSync(join(folder, 'providers.json'), '[{"id":"other"}]');
        await expect(signIns.start(id)).rejects.toThrow(
          join(folder, 'providers.json'),
        );
      }
    } finally {
      signIns.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(process.platform === 'win32')('SignIns', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sign-ins-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  let signIns: SignIns | undefined;
  afterEach(() => {
    signIns?.close();
    signIns = undefined;
  });

  function standIn(name: string, script: string): string {
    const path = join(dir, name);
    writeFileSync(path, `#!/bin/sh\n${script}\n`);
    chmodSync(path, 0o755);
    return path;
  }

  /**
   * Claude Code as its sign-in behaves: prints the page, then waits for a
   * code on its input or for the browser. Writes how it was started.
   */
  const claude = standIn(
    'claude',
    `folder="\${CLAUDE_CONFIG_DIR:-${dir}/default}"
mkdir -p "$folder"
echo "$* token=\${CLAUDE_CODE_OAUTH_TOKEN:-none}" > "$folder/started"
[ "$1 $2" = "auth logout" ] && { [ -e "$folder/stuck" ] && { echo "Keychain locked" >&2; exit 1; }; rm -f "$folder/signed-in"; exit 0; }
printf '\\033[1mOpening browser to sign in\\033[0m\\n'
echo "If the browser didn't open, visit:"
echo "https://claude.ai/oauth/authorize?code=true"
printf "Paste code here if prompted > "
read code
[ "$code" = "good" ] && { touch "$folder/signed-in"; echo "Login successful."; exit 0; }
echo "OAuth error: invalid code"
exit 1`,
  );
  const codex = standIn(
    'codex',
    `echo "Starting local login server on http://localhost:1455."
echo "https://auth.openai.com/oauth/authorize?state=1"
exec sleep 30`,
  );

  const programs = (over: Partial<SignInPrograms> = {}): SignInPrograms => ({
    claude: {
      path: () => Promise.resolve(claude),
      env: { PATH: process.env['PATH'], CLAUDE_CODE_OAUTH_TOKEN: 'inherited' },
    },
    codex: { path: () => Promise.resolve(codex), env: {} },
    copilot: { find: () => Promise.resolve(undefined), env: {} },
    ...over,
  });

  const work: AddedConnection = {
    id: 'claude-0a1b2c3d',
    harness: 'claude',
    name: 'Work',
    folder: join(dir, 'work'),
    own: true,
  };

  const google: AddedConnection = {
    ...work,
    id: 'gemini-0a1b2c3d',
    harness: 'gemini',
    folder: join(dir, 'google'),
  };

  function start(
    over: {
      gemini?: string;
      geminiHome?: string;
      programs?: SignInPrograms;
      timeoutMs?: number;
    } = {},
  ): { events: SignIn[]; until: (state: SignIn['state']) => Promise<SignIn> } {
    const events: SignIn[] = [];
    const waiting: (() => void)[] = [];
    signIns?.close();
    signIns = new SignIns({
      gemini: {
        env: {
          PATH: process.env['PATH'],
          GEMINI_CLI_HOME: over.geminiHome ?? join(dir, 'default'),
          GEMINI_FORCE_ENCRYPTED_FILE_STORAGE: 'true',
        },
        find: () =>
          Promise.resolve(
            over.gemini ? { command: over.gemini, args: [] } : undefined,
          ),
      },
      programs: over.programs ?? programs(),
      connections: {
        find: (id) => [work, google].find((item) => item.id === id),
      },
      emit: (signIn) => {
        events.push(signIn);
        for (const wake of waiting.splice(0)) wake();
      },
      ...(over.timeoutMs === undefined ? {} : { timeoutMs: over.timeoutMs }),
    });
    const until = async (state: SignIn['state']): Promise<SignIn> => {
      for (;;) {
        const found = events.find(
          (event) =>
            event.state === state && (state !== 'waiting' || event.url),
        );
        if (found) return found;
        await new Promise<void>((wake) => waiting.push(wake));
      }
    };
    return { events, until };
  }

  it('selects Google in an added folder and waits for a saved login, keeping echoed codes private', async () => {
    const gemini = standIn(
      'google-cli',
      `
[ -t 0 ] && [ "$*" = "--skip-trust" ] && [ -z "$GEMINI_FORCE_ENCRYPTED_FILE_STORAGE" ] || exit 1
echo 'https://geminicli.com/privacy'
echo '● 1. Sign in with Google'
echo '  2. Use Gemini API Key'
read -r choice
[ -z "$choice" ] || exit 2
echo 'https://accounts.google.com/o/oauth2/v2/auth?state=123'
echo 'Enter the authorization code:'
read -r code
[ "$code" = "private-code" ] || exit 3
mkdir -p "$GEMINI_CLI_HOME/.gemini"
echo '{"security":{"auth":{"selectedType":"oauth-personal"}}}' > "$GEMINI_CLI_HOME/.gemini/settings.json"
echo saved > "$GEMINI_CLI_HOME/.gemini/oauth_creds.json"
exec sleep 30`,
    );
    const { events, until } = start({ gemini });
    const first = await signIns!.start(google.id);
    expect(await signIns!.start(google.id)).toBe(first);
    const page = await until('waiting');
    expect(page.url).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth?state=123',
    );
    await vi.waitFor(() => expect(events.at(-1)?.takesCode).toBe(true));
    signIns!.code(google.id, 'private-code');
    await until('done');
    expect(
      readFileSync(join(google.folder, '.gemini', 'settings.json'), 'utf8'),
    ).toContain('oauth-personal');
    expect(JSON.stringify(events)).not.toContain('private-code');
  });

  it('confirms the browser prompt on the default connection, clears an inherited keychain setting and stops without accepting a code', async () => {
    const gemini = standIn(
      'browser',
      `
[ -z "$GEMINI_FORCE_ENCRYPTED_FILE_STORAGE" ] || exit 1
echo '│ Opening authentication page in your browser. │'
echo '│ Do you want to continue? │'
echo '│ ● 1. Yes │'
read -r answer
echo 'https://accounts.google.com/o/oauth2/v2/auth?state=browser'
exec sleep 30`,
    );
    const { until } = start({ gemini });
    await signIns!.start('gemini');
    expect((await until('waiting')).takesCode).toBe(false);
    expect(() => signIns!.code('gemini', 'wrong')).toThrow(/not waiting/);
    signIns!.stop('gemini');
    expect((await until('stopped')).url).toBeNull();
  });

  it('leaves an unfamiliar selection alone and explains the terminal fallback', async () => {
    const gemini = standIn(
      'changed',
      `
echo '  1. Sign in with Google'
echo '● 2. Use Gemini API Key'
read -r answer
exit 1`,
    );
    const { until } = start({ gemini, timeoutMs: 500 });
    await signIns!.start('gemini');
    expect((await until('failed')).text).toContain("couldn't recognise");
  });

  it('refuses API key settings before starting Gemini', async () => {
    const folder = join(dir, 'refused-home', '.gemini');
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, 'settings.json'),
      '{"selectedAuthType":"gemini-api-key"}',
    );
    const { until } = start({
      gemini: standIn('refused', 'exit 1'),
      geminiHome: join(dir, 'refused-home'),
    });
    await signIns!.start('gemini');
    expect((await until('failed')).text).toContain('API key');
  });

  it('runs Claude Code’s own sign-in, shows its page and passes a code on', async () => {
    const { until } = start();
    const started = await signIns!.start('claude');
    expect(started).toMatchObject({
      id: 'claude',
      state: 'waiting',
      takesCode: true,
    });
    // A second press shows the same sign-in.
    expect(await signIns!.start('claude')).toBe(started);
    const waiting = await until('waiting');
    expect(waiting.url).toBe('https://claude.ai/oauth/authorize?code=true');
    expect(waiting.text).toContain('Opening browser to sign in\n');
    expect(waiting.text).not.toContain('\u001b');
    signIns!.code('claude', 'good');
    const done = await until('done');
    expect(done.text).toContain('Login successful.');
    expect(readFileSync(join(dir, 'default', 'started'), 'utf8')).toBe(
      'auth login --claudeai token=inherited\n',
    );
    // Ended: a code has nowhere to go.
    expect(() => signIns!.code('claude', 'late')).toThrow(/ended/);
  });

  it('signs an added connection in its own folder, without an inherited token', async () => {
    const { until } = start();
    await signIns!.start(work.id);
    await until('waiting');
    signIns!.code(work.id, 'wrong');
    const failed = await until('failed');
    expect(failed.text).toContain('OAuth error: invalid code');
    expect(readFileSync(join(work.folder, 'started'), 'utf8')).toBe(
      'auth login --claudeai token=none\n',
    );
  });

  it('stops a sign-in on request, after a time limit, and on close', async () => {
    const first = start();
    const codexStarted = await signIns!.start('codex');
    expect(codexStarted.takesCode).toBe(false);
    await first.until('waiting');
    signIns!.stop('codex');
    expect(await first.until('stopped')).toMatchObject({
      text: expect.stringContaining('Sign-in stopped.') as unknown,
    });
    expect(() => signIns!.code('codex', 'x')).toThrow(/ended/);

    const timed = start({ timeoutMs: 300 });
    await signIns!.start('codex');
    expect((await timed.until('stopped')).text).toContain('10 minutes');

    const closing = start();
    await signIns!.start('codex');
    await closing.until('waiting');
    signIns!.close();
    expect((await closing.until('stopped')).text).toContain('as it closed');
  });

  it('says stopped once, so a sign-in started right after is not overwritten', async () => {
    const { events, until } = start();
    await signIns!.start('codex');
    await until('waiting');
    signIns!.stop('codex');
    expect(events.at(-1)?.state).toBe('stopped');
    const again = await signIns!.start('codex');
    expect(again.state).toBe('waiting');
    // Give the stopped tool time to end: it must not speak again.
    await new Promise((r) => setTimeout(r, 300));
    const after = events.slice(
      events.lastIndexOf(events.find((e) => e.state === 'stopped')!) + 1,
    );
    expect(after.every((e) => e.state === 'waiting')).toBe(true);
    expect(events.filter((e) => e.state === 'stopped')).toHaveLength(1);
  });

  it('refuses tools it cannot sign in, removed connections and missing tools', async () => {
    start({
      programs: programs({
        codex: { path: () => Promise.resolve(undefined), env: {} },
      }),
    });
    await expect(signIns!.start('antigravity')).rejects.toThrow(
      /can't sign Antigravity CLI in/,
    );
    await expect(signIns!.start('claude-99999999')).rejects.toThrow(/removed/);
    await expect(signIns!.start('codex')).rejects.toThrow(/not installed/);
  });

  it('signs out with the tool’s own command, and says why it failed', async () => {
    mkdirSync(work.folder, { recursive: true });
    writeFileSync(join(work.folder, 'signed-in'), '');
    start();
    await signIns!.signOut(work.id);
    expect(readFileSync(join(work.folder, 'started'), 'utf8')).toBe(
      'auth logout token=none\n',
    );
    writeFileSync(join(work.folder, 'stuck'), '');
    await expect(signIns!.signOut(work.id)).rejects.toThrow(
      'Claude Code could not sign out: Keychain locked',
    );
  });

  it('gives up on a sign-out that hangs', async () => {
    const hangs = standIn('hangs', 'exec sleep 30');
    expect(await runSignOut(hangs, [], {}, 200)).toBe(
      'it did not answer in time.',
    );
  });
});
