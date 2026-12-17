// @vitest-environment happy-dom
import type { HostEvent, SignIn } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import type { HostConnectionState } from '../host-client.ts';
import { createSignIn, signInButton, type SignInApi } from './ai-sign-in.ts';

function setUp({
  answer = (id: string): SignIn => ({
    id: id as SignIn['id'],
    state: 'waiting',
    url: null,
    text: '',
    takesCode: true,
  }),
  fail,
  id = 'claude',
  command = 'claude auth login',
}: {
  id?: SignIn['id'];
  command?: string;
  answer?: (id: string) => SignIn;
  fail?: string;
} = {}) {
  document.body.innerHTML = '<div id="row"></div>';
  const row = document.querySelector<HTMLElement>('#row')!;
  const events = new Set<(event: HostEvent) => void>();
  const states = new Set<(state: HostConnectionState) => void>();
  const calls: { method: string; params: unknown }[] = [];
  const opened: string[] = [];
  const copied: string[] = [];
  let done = 0;
  let signedOut = 0;
  const api: SignInApi = {
    call: (async (method: string, params: { id: string }) => {
      calls.push({ method, params });
      await Promise.resolve();
      if (fail) throw new Error(fail);
      if (method === 'connections.signIn') return answer(params.id);
      return null;
    }) as never,
    openExternal: (url: string) => {
      opened.push(url);
      return Promise.resolve();
    },
    copyText: (text: string) => {
      copied.push(text);
      return Promise.resolve();
    },
    onHostEvent: (listener) => {
      events.add(listener);
      return () => events.delete(listener);
    },
    onHostState: (listener) => {
      states.add(listener);
      return () => states.delete(listener);
    },
  };
  const part = createSignIn(api, id, { onDone: () => (done += 1) });
  const button = signInButton(
    api,
    { kind: 'signIn', command },
    { id, part, onSignedOut: () => (signedOut += 1) },
  );
  const signOut = signInButton(
    api,
    { kind: 'signOut', command: 'claude auth logout' },
    { id, part, onSignedOut: () => (signedOut += 1) },
  );
  row.append(button, signOut, part.element);
  const emit = (signIn: Partial<SignIn>) => {
    const data: SignIn = {
      id,
      state: 'waiting',
      url: 'https://claude.ai/oauth/authorize?code=true',
      text: 'Opening browser to sign in…\n',
      takesCode: true,
      ...signIn,
    };
    for (const listener of events)
      listener({ type: 'event', event: 'connections.signIn', data });
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const q = <T extends Element>(s: string) => row.querySelector<T>(s)!;
  return {
    part,
    calls,
    opened,
    copied,
    emit,
    flush,
    q,
    button,
    signOut,
    states,
    done: () => done,
    signedOut: () => signedOut,
  };
}

describe('signing in from a row', () => {
  it('shows the GitHub device code and only names a login the CLI reports', () => {
    const id = 'copilot-abcd1234';
    const { emit, q, opened } = setUp({ id });
    const url = 'https://github.com/login/device';
    emit({ id, url, text: 'Enter code ABCD-1234', takesCode: false });
    expect(q('.ai-sign-in-said').textContent).toContain('ABCD-1234');
    q<HTMLButtonElement>('.ai-sign-in-actions button').click();
    expect(opened).toEqual([url]);
    emit({ id, state: 'done', text: 'Logged in as @ada-work' });
    expect(q('.ai-sign-in-said').textContent).toBe('Signed in as @ada-work');
    // The wording of `copilot login --with-token` on 1.0.128.
    emit({
      id,
      state: 'done',
      text: 'Signed in successfully as test-user (https://github.com).',
    });
    expect(q('.ai-sign-in-said').textContent).toBe('Signed in as @test-user');
    emit({ id, state: 'done', text: 'Login successful.' });
    expect(q('.ai-sign-in-said').textContent).toBe('Signed in');
  });

  it('starts the sign-in, offers its page, and passes a code on', async () => {
    const { button, calls, emit, flush, q, opened, done } = setUp();
    expect(q('.ai-sign-in').hasAttribute('hidden')).toBe(true);
    button.click();
    expect(q('.ai-sign-in-said').textContent).toBe(
      "Starting Claude Code's sign-in…",
    );
    await flush();
    expect(calls).toEqual([
      { method: 'connections.signIn', params: { id: 'claude' } },
    ]);
    emit({ id: 'codex' });
    expect(q('.ai-sign-in-said').textContent).toBe(
      "Starting Claude Code's sign-in…",
    );
    emit({});
    expect(q('.ai-sign-in-said').textContent).toContain(
      'Finish signing in to Claude Code in your browser.',
    );
    q<HTMLButtonElement>('.ai-sign-in-actions button').click();
    expect(opened).toEqual(['https://claude.ai/oauth/authorize?code=true']);
    expect(q<HTMLFormElement>('.ai-sign-in-form').hidden).toBe(false);
    q<HTMLInputElement>('.ai-sign-in-code').value = '  abc#def ';
    // Output that comes while the code is typed keeps it.
    emit({ text: 'Opening browser to sign in…\nWaiting…\n' });
    q<HTMLFormElement>('.ai-sign-in-form').requestSubmit();
    await flush();
    expect(calls.at(-1)).toEqual({
      method: 'connections.signInCode',
      params: { id: 'claude', code: 'abc#def' },
    });
    emit({ state: 'done', text: 'Login successful.\n' });
    expect(q('.ai-sign-in-said').textContent).toBe('Signed in to Claude Code.');
    expect(q<HTMLFormElement>('.ai-sign-in-form').hidden).toBe(true);
    expect(done()).toBe(1);
  });

  it('shows Gemini’s fallback reason and copies the command for the added connection', async () => {
    const command = "GEMINI_CLI_HOME='/work' gemini";
    const { button, emit, q, flush, copied } = setUp({
      id: 'gemini-0a1b2c3d',
      command,
    });
    button.click();
    await flush();
    emit({
      state: 'failed',
      url: null,
      takesCode: false,
      text: 'Unknown Gemini screen.',
    });
    expect(q('.ai-sign-in-said').textContent).toBe('Unknown Gemini screen.');
    expect(q<HTMLDetailsElement>('.ai-install-details').hidden).toBe(true);
    q<HTMLButtonElement>('.ai-sign-in .ai-sub-fix button').click();
    await flush();
    expect(copied).toEqual([command]);
  });

  it('shows what the tool printed when it fails, with the command for a terminal', async () => {
    const { button, emit, flush, q, copied } = setUp();
    button.click();
    await flush();
    emit({ state: 'failed', text: 'OAuth error: invalid code\n' });
    expect(q('.ai-sign-in-said').textContent).toContain(
      'The sign-in did not finish.',
    );
    expect(q<HTMLDetailsElement>('.ai-install-details').open).toBe(true);
    expect(q('.ai-install-log').textContent).toBe(
      'OAuth error: invalid code\n',
    );
    expect(q<HTMLElement>('.ai-sign-in .ai-sub-fix').hidden).toBe(false);
    q<HTMLButtonElement>('.ai-sign-in .ai-sub-fix button').click();
    await flush();
    expect(copied).toEqual(['claude auth login']);
  });

  it('stops on request and when the host goes away', async () => {
    const { button, emit, flush, q, calls, states } = setUp();
    button.click();
    await flush();
    emit({});
    const stop = [...q('.ai-sign-in-actions').querySelectorAll('button')].find(
      (b) => b.textContent === 'Stop',
    )!;
    stop.click();
    await flush();
    expect(calls.at(-1)).toEqual({
      method: 'connections.signInStop',
      params: { id: 'claude' },
    });
    for (const listener of states)
      listener({ status: 'disconnected' } as never);
    expect(q('.ai-sign-in-said').textContent).toContain('lost touch');
  });

  it('says why the sign-in could not start', async () => {
    const { button, flush, q } = setUp({
      fail: 'Claude Code is not installed on this computer.',
    });
    button.click();
    await flush();
    await flush();
    expect(q('.ai-sign-in-said').textContent).toBe(
      'Claude Code is not installed on this computer.',
    );
  });

  it('signs out on a second press', async () => {
    const { signOut, calls, flush, signedOut, q } = setUp();
    const button = signOut.querySelector('button')!;
    button.click();
    expect(calls).toEqual([]);
    expect(button.textContent).toBe(
      'Sign out? Runs on it stop until you sign in',
    );
    button.click();
    await flush();
    expect(calls).toEqual([
      { method: 'connections.signOut', params: { id: 'claude' } },
    ]);
    expect(signedOut()).toBe(1);
    expect(q('.ai-sign-in-said').textContent).toBe(
      'Signed out of Claude Code.',
    );
  });
});
