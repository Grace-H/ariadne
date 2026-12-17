import type { RunHarness, RunModel } from '@ariadne/contracts';
import { CLAUDE_MODELS } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Harness } from './harness.ts';
import { ModelLists } from './model-lists.ts';

const OWN: RunModel[] = [{ id: 'claude-own-5-5', label: 'Claude Own 5.5' }];

/** Harnesses whose `models` answers only when the test says so. */
function slowHarnesses() {
  const waiting = new Map<string, (models: RunModel[]) => void>();
  const asked: string[] = [];
  const harnesses = new Proxy({} as Record<RunHarness, Harness>, {
    get: (_target, name: string) => ({
      models: () =>
        new Promise<RunModel[]>((resolve) => {
          asked.push(name);
          waiting.set(name, resolve);
        }),
    }),
  });
  const answer = (name: string, list: RunModel[]) => waiting.get(name)?.(list);
  return { harnesses, asked, answer };
}

const noConnections = { find: () => undefined, all: () => [] };

describe('ModelLists', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers with the stand-in when a tool is slow, and keeps its list for the next ask', async () => {
    vi.useFakeTimers();
    const slow = slowHarnesses();
    const lists = new ModelLists(slow.harnesses, noConnections, {
      answerWithinMs: 6_000,
    });
    const first = lists.on('claude');
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await first).toEqual({ models: CLAUDE_MODELS, unverified: true });
    // An agent without a stand-in shows none, marked unverified.
    const codex = lists.on('codex');
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await codex).toEqual({ models: [], unverified: true });

    slow.answer('claude', OWN);
    expect(await lists.on('claude')).toEqual({
      models: OWN,
      unverified: false,
    });
    // Each tool started once; Claude's late list was kept.
    expect(slow.asked).toEqual(['claude', 'codex']);
  });

  it('answers a slow added connection with no models, and leaves no timer behind', async () => {
    vi.useFakeTimers();
    const slow = slowHarnesses();
    const lists = new ModelLists(slow.harnesses, noConnections, {
      answerWithinMs: 6_000,
    });
    const work = lists.of({ harness: 'claude', connection: 'work', env: {} });
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await work).toEqual({ models: [], unverified: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for a tool that answers in time', async () => {
    vi.useFakeTimers();
    const slow = slowHarnesses();
    const lists = new ModelLists(slow.harnesses, noConnections, {
      answerWithinMs: 6_000,
    });
    const asked = lists.on('claude');
    await vi.advanceTimersByTimeAsync(5_000);
    slow.answer('claude', OWN);
    expect(await asked).toEqual({ models: OWN, unverified: false });
    expect(vi.getTimerCount()).toBe(0);
  });
});
