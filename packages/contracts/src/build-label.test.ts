import { describe, expect, it } from 'vitest';
import { buildLabel } from './build-label.ts';

describe('buildLabel', () => {
  it('names CI builds by number', () => {
    expect(buildLabel('0.1.92')).toBe('build 92');
    expect(buildLabel('1.2.3')).toBe('version 1.2.3');
  });
});
