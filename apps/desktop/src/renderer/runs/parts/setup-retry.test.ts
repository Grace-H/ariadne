// @vitest-environment happy-dom
import type { AgentRun } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunsContext } from './context.ts';
import { makeRun } from '../runs-test-setup.ts';
import { createSetupRetry } from './setup-retry.ts';

function setup(connected = true) {
  const calls: unknown[] = [];
  const release: { done: (run: AgentRun) => void; fail: (e: Error) => void } = {
    done: () => {},
    fail: () => {},
  };
  const context = {
    connected,
    onError: vi.fn(),
    api: {
      call: (method: string, params: unknown) => {
        calls.push([method, params]);
        return new Promise<AgentRun>((resolve, reject) => {
          release.done = resolve;
          release.fail = reject;
        });
      },
    },
  } as unknown as RunsContext;
  const changed = vi.fn();
  const focusReply = vi.fn();
  const retry = createSetupRetry(context, changed, focusReply);
  document.body.append(retry.element);
  return { retry, calls, release, changed, focusReply, context };
}

afterEach(() => document.body.replaceChildren());

describe('Retry setup', () => {
  it('shows only for a run that failed in setup', () => {
    const t = setup();
    t.retry.render(makeRun({ status: 'failed', setup: 'failed' }));
    expect(t.retry.element.hidden).toBe(false);
    t.retry.render(makeRun({ status: 'failed', setup: null }));
    expect(t.retry.element.hidden).toBe(true);
    t.retry.render(makeRun({ status: 'queued', setup: 'failed' }));
    expect(t.retry.element.hidden).toBe(true);
  });

  it('sends the run back, busy while it does, and hands the answer on', async () => {
    const t = setup();
    const run = makeRun({ status: 'failed', setup: 'failed' });
    t.retry.render(run);
    const press = t.retry.element.querySelector('button')!;
    press.click();
    press.click();
    expect(t.calls).toEqual([['runs.retrySetup', { id: run.id }]]);
    expect(press.textContent).toBe('Retrying…');
    expect(press.getAttribute('aria-disabled')).toBe('true');
    const queued = makeRun({ ...run, status: 'queued' });
    t.release.done(queued);
    await vi.waitFor(() => expect(t.changed).toHaveBeenCalledWith(queued));
    expect(press.textContent).toBe('Retry setup');
  });

  it('reports a failure and can be pressed again', async () => {
    const t = setup();
    t.retry.render(makeRun({ status: 'failed', setup: 'failed' }));
    const press = t.retry.element.querySelector('button')!;
    press.click();
    t.release.fail(new Error('This run’s setup did not fail'));
    await vi.waitFor(() => expect(t.context.onError).toHaveBeenCalled());
    expect(press.disabled).toBe(false);
  });

  it('keeps the keyboard in the run once the press hid the button', () => {
    const t = setup();
    t.retry.render(makeRun({ status: 'failed', setup: 'failed' }));
    t.retry.element.querySelector('button')!.focus();
    t.retry.render(makeRun({ status: 'queued', setup: 'failed' }));
    expect(t.focusReply).toHaveBeenCalled();
  });

  it('cannot be pressed while the host is away', () => {
    const t = setup(false);
    t.retry.render(makeRun({ status: 'failed', setup: 'failed' }));
    expect(t.retry.element.querySelector('button')!.disabled).toBe(true);
  });
});
