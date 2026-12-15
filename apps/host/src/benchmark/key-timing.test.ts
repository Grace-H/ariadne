import { describe, expect, it } from 'vitest';
import { keySamples, keyTime } from './key-timing.ts';

// A key at 0 ms whose handlers take 80 ms, then a frame, then 1 ms more.
describe('key time', () => {
  it('keeps the handlers work when the frame ran before the timer', () => {
    const time = keyTime({ at: 0, frameAt: 80, timerAt: 81, endAt: 81 });
    expect(time.adjusted).toBeGreaterThanOrEqual(80);
    expect(time.raw).toBe(81);
  });

  it('keeps the handlers work when the timer ran before the frame', () => {
    const time = keyTime({ at: 0, timerAt: 80, frameAt: 81, endAt: 82 });
    expect(time.adjusted).toBeGreaterThanOrEqual(80);
  });

  it('gives the same time in either order', () => {
    const frameFirst = keyTime({ at: 0, frameAt: 80, timerAt: 81, endAt: 81 });
    const timerFirst = keyTime({ at: 0, timerAt: 80, frameAt: 81, endAt: 81 });
    expect(Math.abs(frameFirst.adjusted - timerFirst.adjusted)).toBeLessThan(2);
  });

  it('leaves out only the idle wait the timer showed', () => {
    // Handlers done at 2 ms, the frame at 16 ms, the end at 17 ms.
    const time = keyTime({ at: 0, timerAt: 2, frameAt: 16, endAt: 17 });
    expect(time).toEqual({ raw: 17, adjusted: 3 });
  });

  it('leaves out nothing when no timer ran before the frame', () => {
    expect(keyTime({ at: 0, frameAt: 16, endAt: 17 })).toEqual({
      raw: 17,
      adjusted: 17,
    });
  });

  it('times overlapping keys with slow handlers one by one', () => {
    const { times, raw } = keySamples([
      { at: 0, frameAt: 80, timerAt: 81, endAt: 82 },
      { at: 10, timerAt: 90, frameAt: 91, endAt: 92 },
      { at: 20, frameAt: 100, endAt: 101 },
    ]);
    expect(times.every((time) => time >= 70)).toBe(true);
    expect(raw).toEqual([82, 82, 81]);
  });
});
