import type { HostEvent } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Connection } from '../host-feature.ts';
import { resourcesFeature } from './rpc.ts';

const part = { memoryMb: 100, cpuPercent: 1 };
const meter = {
  read: vi.fn(async () => ({
    host: part,
    programs: { ...part, count: 1 },
  })),
};
const line = { id: 'app' as const, count: 1, ...part };

function connection() {
  const sent: HostEvent[] = [];
  const socket = {
    OPEN: 1,
    readyState: 1,
    send: (data: string) => sent.push(JSON.parse(data) as HostEvent),
  };
  return { connection: { socket } as unknown as Connection, sent };
}

function requestId(sent: HostEvent[]): string {
  const event = sent.at(-1);
  if (event?.event !== 'resources.request') throw new Error('no request');
  return event.data.requestId;
}

beforeEach(() => {
  vi.useFakeTimers();
  meter.read.mockClear();
});
afterEach(() => vi.useRealTimers());

function setUp() {
  const feature = resourcesFeature(meter);
  const { connection: desktop, sent } = connection();
  void feature.handlers['resources.serve']({}, desktop);
  return { feature, desktop, sent };
}

describe('resources read on demand', () => {
  it('reads the host alone when no desktop is connected', async () => {
    const feature = resourcesFeature(meter);
    const reading = feature.agentTools.resources();
    await vi.advanceTimersByTimeAsync(1_000);
    const { desktop, programs, use } = await reading;
    expect(desktop).toBe(false);
    expect(programs).toBe(true);
    expect(use.host).toBe('connected');
  });

  it('gives a partial reading when the desktop does not answer in time', async () => {
    const { feature } = setUp();
    const reading = feature.agentTools.resources();
    await vi.advanceTimersByTimeAsync(2_000 + 1_000 + 2_000);
    expect((await reading).desktop).toBe(false);
  });

  it('gives a partial reading when the desktop disconnects while waiting', async () => {
    const { feature, desktop } = setUp();
    const reading = feature.agentTools.resources();
    await vi.advanceTimersByTimeAsync(0);
    feature.disconnect?.(desktop);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await reading).desktop).toBe(false);
  });

  it('ends the wait when another connection takes over serving', async () => {
    const { feature, sent } = setUp();
    const reading = feature.agentTools.resources();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    void feature.handlers['resources.serve']({}, connection().connection);
    await vi.advanceTimersByTimeAsync(1_000);
    // The first wait was ended without lines; the new desktop is asked next.
    expect((await reading).desktop).toBe(false);
  });

  it('counts the desktop in when it answers, and ignores a late reply', async () => {
    const { feature, desktop, sent } = setUp();
    const reading = feature.agentTools.resources();
    await vi.advanceTimersByTimeAsync(0);
    const id = requestId(sent);
    expect(
      feature.handlers['resources.answer'](
        { requestId: id, lines: [line] },
        desktop,
      ),
    ).toEqual({ accepted: true });
    const { desktop: counted, use } = await reading;
    expect(counted).toBe(true);
    expect(use.lines.map((l) => l.id)).toContain('app');
    expect(
      feature.handlers['resources.answer'](
        { requestId: id, lines: [line] },
        desktop,
      ),
    ).toEqual({ accepted: false });
  });

  it('shares one reading between simultaneous calls', async () => {
    const { feature, sent } = setUp();
    const first = feature.agentTools.resources();
    const second = feature.agentTools.resources();
    expect(second).toBe(first);
    await vi.advanceTimersByTimeAsync(6_000);
    await first;
    expect(
      sent.filter((e) => e.event === 'resources.request').length,
    ).toBeLessThanOrEqual(2);
    expect(meter.read.mock.calls.length).toBeLessThanOrEqual(2);
  });
});
