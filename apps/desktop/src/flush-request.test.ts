import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { requestFlush } from './flush-request.ts';

/** A window that records requests; the test answers them by hand. */
function setup() {
  const window = {};
  const requests: number[] = [];
  const replies = new Set<(s: unknown, id: unknown, saved: unknown) => void>();
  const ask = () =>
    requestFlush({
      send: (id) => requests.push(id),
      listen: (onReply) => {
        replies.add(onReply);
        return () => replies.delete(onReply);
      },
      isWindow: (sender) => sender === window,
    });
  const reply = (id: number, saved: unknown = true, sender: unknown = window) =>
    [...replies].forEach((r) => r(sender, id, saved));
  return { ask, requests, reply, replies };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('requestFlush', () => {
  it('resolves with the answer to its own request', async () => {
    const t = setup();
    const result = t.ask();
    t.reply(t.requests[0]!, true);
    expect(await result).toBe(true);
    expect(t.replies.size).toBe(0);
  });

  it('is not saved when the window says some edits failed', async () => {
    const t = setup();
    const result = t.ask();
    t.reply(t.requests[0]!, false);
    expect(await result).toBe(false);
  });

  it('ignores a late reply to a timed-out request', async () => {
    const t = setup();
    const first = t.ask();
    await vi.advanceTimersByTimeAsync(3000);
    expect(await first).toBe(false);

    const second = t.ask();
    let settled = false;
    void second.then(() => (settled = true));
    t.reply(t.requests[0]!, true); // the first request's late answer
    await Promise.resolve();
    expect(settled).toBe(false);

    t.reply(t.requests[1]!, true);
    expect(await second).toBe(true);
  });

  it('ignores a reply from another window or without an id', async () => {
    const t = setup();
    const result = t.ask();
    t.reply(t.requests[0]!, true, {});
    [...t.replies].forEach((r) => r({}, undefined, true));
    let settled = false;
    void result.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await result).toBe(false);
  });
});
