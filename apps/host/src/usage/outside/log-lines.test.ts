import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readLogPart } from './log-lines.ts';

let dir: string;
let file: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ariadne-log-lines-'));
  file = join(dir, 'log.jsonl');
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const texts = (part: ReturnType<typeof readLogPart>) =>
  part.lines.map((line) => [line.text, line.at]);

describe('reading log lines', () => {
  it('reads whole lines from where the last read ended', () => {
    writeFileSync(file, 'one\ntwo\nthr');
    const first = readLogPart(file, { from: 0, budget: 1_000 });
    expect(texts(first)).toEqual([
      ['one', 0],
      ['two', 4],
    ]);
    // The line still being written waits.
    expect(first.end).toBe(8);
    appendFileSync(file, 'ee\n');
    const second = readLogPart(file, { from: first.end, budget: 1_000 });
    expect(texts(second)).toEqual([['three', 8]]);
    expect(second.end).toBe(14);
  });

  it('skips and counts a line past the cap, once it ends', () => {
    const long = 'x'.repeat(5_000);
    writeFileSync(file, `before\n${long}`);
    const writing = readLogPart(file, { from: 0, budget: 100, maxLine: 1_000 });
    expect(texts(writing)).toEqual([['before', 0]]);
    expect(writing.tooLong).toBe(0);
    appendFileSync(file, `\nafter\n`);
    const done = readLogPart(file, {
      from: writing.end,
      budget: 100,
      maxLine: 1_000,
    });
    // The skipped line meets the budget: the next part has what follows.
    expect(done.lines).toEqual([]);
    expect(done.tooLong).toBe(1);
    expect(done.end).toBe(5_008);
    const next = readLogPart(file, { from: done.end, budget: 100 });
    expect(texts(next)).toEqual([['after', 5_008]]);
    expect(next.end).toBe(5_014);
  });

  it('stops near its budget, at the end of a line', () => {
    writeFileSync(file, 'a'.repeat(99) + '\n' + 'b'.repeat(99) + '\n');
    const part = readLogPart(file, { from: 0, budget: 10 });
    // One chunk is read whole, so both lines come; the end is a line's.
    expect(part.end % 100).toBe(0);
    expect(part.lines.length).toBeGreaterThan(0);
  });

  it.each([1_022, 1_023, 1_024, 1_500])(
    'ends a part at its budget plus one line, with lines of %i bytes',
    (size) => {
      const budget = 8 * 1024 * 1024;
      const line = 'x'.repeat(size - 1) + '\n';
      const lines = Math.ceil((budget * 2.5) / size);
      writeFileSync(file, line.repeat(lines));
      let from = 0;
      let read = 0;
      let parts = 0;
      while (from < size * lines) {
        const part = readLogPart(file, { from, budget });
        expect(part.end - from).toBeLessThan(budget + size);
        // Only the last part may fall short of the budget.
        if (part.end < size * lines)
          expect(part.end - from).toBeGreaterThanOrEqual(budget);
        read += part.lines.length;
        from = part.end;
        parts += 1;
        if (parts > 4) break;
      }
      // Every line was read once, in a few parts, none unbounded.
      expect(read).toBe(lines);
      expect(parts).toBeLessThanOrEqual(3);
    },
  );

  it('stops at the budget with a long line and a partial last line', () => {
    const long = 'y'.repeat(900);
    writeFileSync(file, `${long}\n${long}\n${long}\nunfinished`);
    const part = readLogPart(file, { from: 0, budget: 1_000, maxLine: 1_000 });
    expect(part.lines).toHaveLength(2);
    expect(part.end).toBe(1_802);
    const rest = readLogPart(file, { from: part.end, budget: 1_000 });
    expect(rest.lines.map((line) => line.text)).toEqual([long]);
    // Only the line still being written is left.
    expect(rest.end).toBe(2_703);
  });
});
