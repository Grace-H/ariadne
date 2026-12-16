import { expect, it } from 'vitest';
import { slowestFiles } from './test-times.mjs';

it('shows the five slowest files in seconds, longest first', () => {
  const files = [1, 2000, 900, 12000, 300, 4100].map((duration, index) => ({
    relativeModuleId: `test/${index}.test.ts`,
    diagnostic: () => ({ duration }),
  }));
  expect(slowestFiles(files)).toBe(
    [
      'Slowest test files:',
      '  12.0 s  test/3.test.ts',
      '  4.1 s  test/5.test.ts',
      '  2.0 s  test/1.test.ts',
      '  0.9 s  test/2.test.ts',
      '  0.3 s  test/4.test.ts',
    ].join('\n'),
  );
});

it('omits the heading when no test files ran', () => {
  expect(slowestFiles([])).toBe('');
});
