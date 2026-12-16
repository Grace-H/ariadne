import { describe, expect, it } from 'vitest';
import { typicalMs } from '../../../../test-fixtures/timing.ts';
import { limitError } from './limit-errors.ts';

const NOW = new Date('2026-12-16T12:00:00.000Z');

describe('limitError', () => {
  it('reads how long Gemini CLI says its quota takes to reset', () => {
    expect(
      limitError(
        'You have exhausted your capacity on this model. Your quota will reset after 3h50m12s.',
        NOW,
      ),
    ).toEqual({ resetsAt: '2026-12-16T15:50:12.000Z' });
  });

  it('reads a wait in words and a time stamp', () => {
    expect(
      limitError('Usage limit reached. Try again in 2 hours 5 minutes.', NOW),
    ).toEqual({ resetsAt: '2026-12-16T14:05:00.000Z' });
    expect(
      limitError(
        'Premium request limit reached; resets at 2026-12-17T00:00:00Z.',
        NOW,
      ),
    ).toEqual({ resetsAt: '2026-12-17T00:00:00.000Z' });
  });

  it('is a limit with no time when the tool gives none or an unbelievable one', () => {
    expect(limitError('Quota exceeded for this plan.', NOW)).toEqual({
      resetsAt: null,
    });
    expect(limitError('Quota exceeded, reset in 900 days', NOW)).toEqual({
      resetsAt: null,
    });
    expect(
      limitError('Rate limit reached, resets at 2020-01-01T00:00:00Z', NOW),
    ).toEqual({ resetsAt: null });
  });

  it('leaves overloaded, network and short retries alone', () => {
    expect(limitError('The model is overloaded. Try again later.', NOW)).toBe(
      null,
    );
    expect(limitError('503 Service unavailable: rate limit', NOW)).toBe(null);
    expect(limitError('fetch failed: ETIMEDOUT', NOW)).toBe(null);
    expect(limitError('Too many requests. Retry in 20 seconds.', NOW)).toBe(
      null,
    );
    expect(limitError('The tool crashed', NOW)).toBe(null);
  });

  it('reads only the start of a huge error, quickly', () => {
    const huge = `quota ${'1'.repeat(5_000_000)} reset ${'9 '.repeat(100_000)}`;
    const long = `quota reset ${'5h'.repeat(1_000_000)}`;
    expect(typicalMs(() => limitError(huge, NOW))).toBeLessThan(50);
    expect(typicalMs(() => limitError(long, NOW))).toBeLessThan(50);
  });
});
