// @vitest-environment happy-dom
import {
  CLAUDE_PROBLEM_TEXT,
  DEFAULT_LIMITS,
  NO_GIT,
  OWN_CONNECTIONS,
  claudeApiKeyText,
  type ConnectionStatus,
} from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  checkConnections,
  resetConnectionChecks,
} from '../connection-checks.ts';
import {
  resetIdentities,
  useIdentitySetup,
} from '../identities/identity-setup.ts';
import {
  PERSONAL_ID,
  WORK_ID,
  makeRun,
  resetClock,
  flush,
  setup,
} from './runs-test-setup.ts';

HTMLElement.prototype.showPopover ??= function show() {};
HTMLElement.prototype.hidePopover ??= function hide() {};

const status = (
  id: ConnectionStatus['id'],
  signedIn: boolean,
): ConnectionStatus => ({
  id,
  found: `/bin/${id}`,
  version: '1.0',
  signedIn,
  account: null,
  problem: signedIn ? null : `${id} is not signed in`,
  fixes: signedIn ? [] : ([{ kind: 'signIn' }] as never),
});

const buttons = (root: HTMLElement) =>
  [...root.querySelectorAll('.run-error button')].map((b) => b.textContent);

beforeEach(resetClock);
afterEach(() => {
  resetConnectionChecks();
  resetIdentities();
});

it('shows the checked Copilot login for the run connection, separate from its identity', async () => {
  const identity = (id: string, name: string) => ({
    id,
    name,
    git: NO_GIT,
    browserProfile: null,
    limits: DEFAULT_LIMITS,
    connections: OWN_CONNECTIONS,
  });
  useIdentitySetup({
    defaultId: PERSONAL_ID,
    identities: [identity(PERSONAL_ID, 'Personal'), identity(WORK_ID, 'Work')],
  });
  const t = setup({
    run: makeRun({
      harness: 'copilot',
      connection: 'copilot-0a1b2c3d',
      identity: { id: WORK_ID, name: 'Work' },
      status: 'done',
    }),
  });
  await t.view.show();
  await flush();
  t.state.statuses = [
    { ...status('copilot', true), account: '@personal' },
    { ...status('copilot-0a1b2c3d', true), account: '@office' },
  ];
  await checkConnections(t.api as never);
  const line = t.q('.run-identity');
  expect(line.hidden).toBe(false);
  expect(line.textContent).toMatch(/^Works as Work · .+ · @office$/);
});

describe('a run that stopped on a sign-in problem', () => {
  const RAW = "Authentication error · a retry won't help";

  it.each([
    [
      'signIn',
      CLAUDE_PROBLEM_TEXT.signIn,
      'Claude Code is not signed in.',
      'Sign in',
    ],
    [
      'account',
      CLAUDE_PROBLEM_TEXT.account,
      "This account can't use Claude Code. Sign in with another one, then reply.",
      'Change account',
    ],
    [
      'plan',
      CLAUDE_PROBLEM_TEXT.plan,
      'Your Claude plan does not cover this.',
      'Check your plan',
    ],
    [
      'apiKey',
      claudeApiKeyText('ANTHROPIC_API_KEY'),
      "Claude Code is set up with an API key, which Ariadne doesn't use. Remove the key and sign in with your subscription.",
      'Fix in Settings',
    ],
  ])('says %s once, with its action', async (_kind, error, line, label) => {
    const t = setup({
      run: makeRun({
        status: 'failed',
        error,
        endedAt: '2026-12-09T10:00:00Z',
      }),
      events: [],
    });
    await t.view.show();
    await flush();
    const box = t.q('.run-error');
    expect(box.querySelector('span')!.textContent).toBe(line);
    expect(buttons(t.root)).toEqual([label]);
    // The raw words of the tool and the host's own are not repeated.
    expect(t.root.textContent).not.toContain(RAW);
    expect(t.root.textContent).not.toContain('Sign in under Settings');
    // The header's own Sign in… is for problems without a line of their own.
    expect(
      [...t.root.querySelectorAll('button')].some(
        (b) => b.textContent === 'Sign in…' && !b.hidden,
      ),
    ).toBe(false);
  });

  it('opens Identities for a GitHub-backed Copilot plan refusal', async () => {
    const t = setup({
      run: makeRun({
        status: 'failed',
        harness: 'copilot',
        connection: `copilot-github.${WORK_ID}.office`,
        identity: { id: WORK_ID, name: 'Work' },
        error:
          '@office has no Copilot plan. Pick another Copilot account in Settings › Identities.',
      }),
    });
    await t.view.show();
    await flush();
    expect(t.q('.run-error').textContent).toContain(
      '@office has no Copilot plan',
    );
    const fix = t.q<HTMLButtonElement>('[aria-label="Open Identities"]');
    expect(fix.hidden).toBe(false);
    fix.click();
    expect(t.openSettings).toHaveBeenCalledWith('identities');
  });

  it('opens the connection in Settings from Sign in', async () => {
    const t = setup({
      run: makeRun({ status: 'failed', error: CLAUDE_PROBLEM_TEXT.signIn }),
    });
    await t.view.show();
    await flush();
    t.q<HTMLButtonElement>('.run-error button').click();
    expect(t.openSettings).toHaveBeenCalledWith('assistant#connection-claude');
  });

  it('keeps other errors as the host worded them', async () => {
    const t = setup({
      run: makeRun({ status: 'failed', error: 'Claude Code stopped: crashed' }),
    });
    await t.view.show();
    await flush();
    expect(t.q('.run-error').textContent).toBe('Claude Code stopped: crashed');
    expect(buttons(t.root)).toEqual([]);
  });

  it('asks to sign in before a reply, and lets it through once a check passes', async () => {
    const t = setup({
      run: makeRun({ status: 'failed', error: CLAUDE_PROBLEM_TEXT.signIn }),
    });
    t.state.statuses = [status('claude', false)];
    await t.view.show();
    await flush();
    const input = t.q<HTMLTextAreaElement>('.run-reply-input');
    const send = t.q<HTMLButtonElement>('.run-reply-send');
    expect(input.placeholder).toBe(
      'Sign in first. You can reply once the connection works.',
    );
    expect(send.disabled).toBe(true);
    expect(t.q('.run-error').dataset['state']).toBe('problem');
    // The user signs in; the next check says it works.
    t.state.statuses = [status('claude', true)];
    await checkConnections(t.api as never);
    expect(t.q('.run-error').dataset['state']).toBe('fixed');
    expect(t.q('.run-error').textContent).toBe(
      'Claude Code is ready now. Reply to go on.',
    );
    expect(send.disabled).toBe(false);
    expect(input.placeholder).toBe('Reply to continue (Ctrl+Enter to send)');
  });

  it('keeps replying open for an account or plan problem, which no check can tell', async () => {
    const t = setup({
      run: makeRun({ status: 'failed', error: CLAUDE_PROBLEM_TEXT.plan }),
    });
    await t.view.show();
    await flush();
    expect(t.q<HTMLButtonElement>('.run-reply-send').disabled).toBe(false);
  });

  it('knows a sign-in problem under the identity prefix the host adds', async () => {
    const t = setup({
      run: makeRun({
        status: 'failed',
        error: `Working as Work: ${CLAUDE_PROBLEM_TEXT.signIn}`,
      }),
    });
    await t.view.show();
    await flush();
    expect(buttons(t.root)).toEqual(['Sign in']);
  });
});

describe('New run with an agent that is not signed in', () => {
  it('warns before Start, offers Sign in and says why Start would fail', async () => {
    const t = setup({ remembered: '' });
    t.state.statuses = [status('claude', false)];
    await t.view.show();
    await flush();
    const warning = t.q('.new-run-sign-in');
    expect(warning.hidden).toBe(false);
    expect(warning.querySelector('span')!.textContent).toBe(
      'Claude Code is not signed in.',
    );
    // No terminal command: Settings has the button.
    expect(t.q('.new-run-agent-hint').textContent).not.toContain('terminal');
    for (const name of ['.new-run-start', '.new-run-queue']) {
      const control = t.q<HTMLButtonElement>(name);
      expect(control.title).toBe(
        'Claude Code is not signed in, so this run would stop at once. Sign in first.',
      );
      expect(control.getAttribute('aria-describedby')).toBe(warning.id);
      // It still goes through: the check may be older than a sign-in.
      expect(control.disabled).toBe(false);
    }
    t.q<HTMLTextAreaElement>('.new-run-prompt').value = 'Add a jump sound';
    t.q<HTMLFormElement>('.new-run').requestSubmit();
    await flush();
    expect(t.calls.some((c) => c.method === 'runs.start')).toBe(true);
    warning.querySelector('button')!.click();
    expect(t.openSettings).toHaveBeenCalledWith(
      'assistant#connection-claude-sign-in connection-claude',
    );
  });

  it('goes once a check finds the agent signed in, and is silent for an agent not installed', async () => {
    const t = setup({ remembered: '' });
    t.state.statuses = [status('claude', false)];
    await t.view.show();
    await flush();
    t.state.statuses = [status('claude', true)];
    await checkConnections(t.api as never);
    expect(t.q('.new-run-sign-in').hidden).toBe(true);
    expect(t.q<HTMLButtonElement>('.new-run-start').title).toBe('');
    t.state.statuses = [{ ...status('claude', false), found: null }];
    await checkConnections(t.api as never);
    expect(t.q('.new-run-sign-in').hidden).toBe(true);
  });
});
