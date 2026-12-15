import { describe, expect, it } from 'vitest';
import { isNewerVersion, isOlderVersion } from './update-version.ts';

describe('isOlderVersion', () => {
  it('compares release builds and ignores dev hosts', () => {
    expect(isOlderVersion('0.1.89', '0.1.92')).toBe(true);
    expect(isOlderVersion('0.1.92', '0.1.92')).toBe(false);
    expect(isOlderVersion('0.1.100', '0.1.92')).toBe(false);
    expect(isOlderVersion('0.0.0', '0.1.92')).toBe(false);
    expect(isOlderVersion('next', '0.1.92')).toBe(false);
  });
});

describe('isNewerVersion', () => {
  it('replaces an offered build only with a newer one', () => {
    expect(isNewerVersion('0.1.128', '0.1.126')).toBe(true);
    expect(isNewerVersion('0.1.126', '0.1.126')).toBe(false);
    expect(isNewerVersion('0.1.120', '0.1.126')).toBe(false);
    expect(isNewerVersion('1.0.0-beta', '0.1.126')).toBe(true);
  });
});
