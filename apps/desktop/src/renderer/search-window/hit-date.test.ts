import { describe, expect, it } from 'vitest';
import { hitDate } from './hit-date.ts';

describe('hitDate', () => {
  const now = new Date(2026, 11, 16, 15, 0);
  const at = (...parts: [number, number, number, number?, number?]) =>
    new Date(...parts).toISOString();

  it('says minutes and hours today, the weekday this week, else the date', () => {
    expect(hitDate(at(2026, 11, 16, 14, 55), now)).toBe('5m');
    expect(hitDate(at(2026, 11, 16, 12, 0), now)).toBe('3h');
    expect(hitDate(at(2026, 11, 14, 9, 0), now)).toBe('Mon');
    // The test machine writes dates the en-US way.
    expect(hitDate(at(2026, 10, 2, 9, 0), now)).toBe('Nov 2');
    expect(hitDate(at(2025, 10, 2, 9, 0), now)).toBe('Nov 2, 2025');
  });

  it('says Today for later today, and nothing for a date it can’t read', () => {
    expect(hitDate(at(2026, 11, 16, 18, 0), now)).toBe('Today');
    expect(hitDate('not a date', now)).toBe('');
  });
});
