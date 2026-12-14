import { describe, expect, it } from 'vitest';
import { boundSecrets } from './bound-secret.ts';

function fakeFile(initial?: string) {
  let value = initial;
  return {
    get: () => value,
    available: () => true,
    set: (next: string | null) => {
      value = next ?? undefined;
    },
    raw: () => value,
  };
}

describe('boundSecrets', () => {
  it('keeps a secret with its binding and reads both back', () => {
    const file = fakeFile();
    const store = boundSecrets(file);
    expect(store.get()).toBeUndefined();
    store.set({ secret: 'app-password', binding: 'a' });
    expect(store.get()).toEqual({ secret: 'app-password', binding: 'a' });
    store.set(null);
    expect(store.get()).toBeUndefined();
  });

  it('reads a secret an older version stored without its account', () => {
    const store = boundSecrets(fakeFile('old-password'));
    expect(store.get()).toEqual({ secret: 'old-password', binding: undefined });
  });

  it('does not take a password that looks like JSON for a binding', () => {
    for (const password of ['{"secret":"x"}', '123', 'null', '"x"'])
      expect(boundSecrets(fakeFile(password)).get()).toEqual({
        secret: password,
        binding: undefined,
      });
  });
});
