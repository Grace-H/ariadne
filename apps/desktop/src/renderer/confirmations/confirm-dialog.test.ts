// @vitest-environment happy-dom
import type { Confirmation, HostEvent } from '@ariadne/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createConfirmations } from './confirm-dialog.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const ask = (id: string, title = 'Forget 2 visits to https://a.example?') =>
  ({
    id,
    title,
    detail: 'Gone for good. This cannot be undone.',
    action: 'Forget',
    asker: 'An agent',
    askedAt: '2026-12-15T10:00:00.000Z',
  }) satisfies Confirmation;

function setup(waiting: Confirmation[]) {
  document.body.innerHTML = '<button id="opener">Opener</button>';
  document.getElementById('opener')!.focus();
  let push: (event: HostEvent) => void = () => undefined;
  const answers: { id: string; allow: boolean }[] = [];
  let refuse = false;
  const api = {
    call: vi.fn((method: string, params?: unknown) => {
      if (method === 'confirmations.answer') {
        if (refuse) return Promise.reject(new Error('offline'));
        answers.push(params as { id: string; allow: boolean });
        return Promise.resolve({ answered: true });
      }
      return Promise.resolve({ confirmations: waiting });
    }),
    onHostEvent: (listener: (event: HostEvent) => void) => {
      push = listener;
      return () => undefined;
    },
    onHostState: () => () => undefined,
    getHostState: () =>
      Promise.resolve({
        status: 'connected' as const,
        health: {
          status: 'ok' as const,
          protocolVersion: 1,
          hostVersion: '0',
          startedAt: '2026-12-15T09:00:00.000Z',
        },
      }),
  };
  createConfirmations(api as never);
  const button = (name: string) =>
    [...document.querySelectorAll('button')].find(
      (b) => b.textContent === name,
    )!;
  return {
    answers,
    button,
    push,
    refuse: () => (refuse = true),
    backdrop: () => document.querySelector<HTMLElement>('.confirm-backdrop')!,
  };
}

describe('the confirm dialog', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('shows nothing until a question waits, then asks with Keep focused', async () => {
    const view = setup([]);
    await settle();
    expect(view.backdrop().hidden).toBe(true);
    view.push({
      type: 'event',
      event: 'confirmations.changed',
      data: { confirmations: [ask('a')] },
    });
    expect(view.backdrop().hidden).toBe(false);
    expect(document.querySelector('.dialog-title')!.textContent).toContain(
      'Forget 2 visits',
    );
    expect(document.activeElement).toBe(view.button('Keep it'));
    expect(view.backdrop().textContent).toContain('An agent asks');
  });

  it('answers yes only from the red button, and gives focus back', async () => {
    const view = setup([ask('a')]);
    await settle();
    view.button('Forget').click();
    await settle();
    expect(view.answers).toEqual([{ id: 'a', allow: true }]);
    expect(view.backdrop().hidden).toBe(true);
    expect(document.activeElement).toBe(document.getElementById('opener'));
  });

  it('says no to Keep it and to Escape, and shows the next question after', async () => {
    const view = setup([ask('a'), ask('b', 'Remove the copy?')]);
    await settle();
    expect(view.backdrop().textContent).toContain('1 more question waits');
    view
      .backdrop()
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    await settle();
    expect(view.answers).toEqual([{ id: 'a', allow: false }]);
    expect(document.querySelector('.dialog-title')!.textContent).toBe(
      'Remove the copy?',
    );
    view.button('Keep it').click();
    await settle();
    expect(view.answers.at(-1)).toEqual({ id: 'b', allow: false });
    expect(view.backdrop().hidden).toBe(true);
  });

  it('keeps the question when the answer did not get through', async () => {
    const view = setup([ask('a')]);
    await settle();
    view.refuse();
    view.button('Forget').click();
    await settle();
    expect(view.backdrop().hidden).toBe(false);
    expect(view.backdrop().textContent).toContain('did not get through');
    expect(view.answers).toEqual([]);
  });

  it('closes when another window answered', async () => {
    const view = setup([ask('a')]);
    await settle();
    view.push({
      type: 'event',
      event: 'confirmations.changed',
      data: { confirmations: [] },
    });
    expect(view.backdrop().hidden).toBe(true);
  });
});
