import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_PENDING_CONFIRMATIONS,
  MAX_CONFIRM_TEXT_CHARS,
} from '@ariadne/contracts';
import { askerOf, Confirmations, notRemoved } from './confirmations.ts';

const request = {
  title: 'Remove?',
  detail: 'For good.',
  action: 'Remove',
  asker: 'An agent',
};

afterEach(() => vi.useRealTimers());

describe('Confirmations', () => {
  it('goes ahead only on the user’s own yes, and tells every window', async () => {
    const confirmations = new Confirmations();
    const changes = vi.fn();
    confirmations.onChange(changes);
    const asked = confirmations.ask(request);
    const [waiting] = confirmations.list();
    expect(waiting).toMatchObject(request);
    expect(confirmations.answer(waiting!.id, true)).toBe(true);
    await expect(asked).resolves.toBe('allowed');
    expect(confirmations.list()).toEqual([]);
    expect(changes).toHaveBeenCalledTimes(2);
    // Answering twice, or an id nobody asked, changes nothing.
    expect(confirmations.answer(waiting!.id, true)).toBe(false);
    expect(confirmations.answer('made-up', true)).toBe(false);
  });

  it('counts a no, a silence, a full queue and a closed host as not allowed', async () => {
    vi.useFakeTimers();
    const confirmations = new Confirmations({ waitMs: 1000 });
    const no = confirmations.ask(request);
    confirmations.answer(confirmations.list()[0]!.id, false);
    await expect(no).resolves.toBe('declined');
    const silent = confirmations.ask(request);
    vi.advanceTimersByTime(1000);
    await expect(silent).resolves.toBe('unanswered');
    expect(confirmations.list()).toEqual([]);
    const waiting = Array.from({ length: MAX_PENDING_CONFIRMATIONS }, () =>
      confirmations.ask(request),
    );
    await expect(confirmations.ask(request)).resolves.toBe('unanswered');
    confirmations.close();
    await expect(Promise.all(waiting)).resolves.toEqual(
      waiting.map(() => 'unanswered'),
    );
    await expect(confirmations.ask(request)).resolves.toBe('unanswered');
  });

  it('ends a question whose call was cancelled', async () => {
    const confirmations = new Confirmations();
    const call = new AbortController();
    const asked = confirmations.ask(request, call.signal);
    call.abort();
    await expect(asked).resolves.toBe('unanswered');
    expect(confirmations.list()).toEqual([]);
    await expect(confirmations.ask(request, AbortSignal.abort())).resolves.toBe(
      'unanswered',
    );
  });

  it('cuts long words and names who asks and what the model is told', () => {
    const confirmations = new Confirmations();
    void confirmations.ask({ ...request, title: 'x'.repeat(5000) });
    expect(confirmations.list()[0]!.title).toHaveLength(MAX_CONFIRM_TEXT_CHARS);
    confirmations.close();
    expect(askerOf({ kind: 'assistant' })).toBe('The assistant');
    expect(askerOf(undefined)).toBe('An agent');
    expect(notRemoved('declined')).toMatch(/said no.*Nothing was removed/);
    expect(notRemoved('unanswered')).toMatch(
      /did not answer.*Nothing was removed/,
    );
  });
});
