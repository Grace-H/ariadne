import type {
  BoundSecret,
  BoundSecretStore,
  SecretStore,
} from './credentials.ts';

/**
 * Keeps the mail secret together with the account it signed in to, as one
 * encrypted value, so a restored workspace cannot pair it with another
 * account. A value from before bindings reads back with no binding.
 */
export function boundSecrets(file: SecretStore): BoundSecretStore {
  return {
    available: () => file.available(),
    set: (stored) => file.set(stored === null ? null : JSON.stringify(stored)),
    get: (): BoundSecret | undefined => {
      const plain = file.get();
      if (plain === undefined) return undefined;
      try {
        const parsed: unknown = JSON.parse(plain);
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          'secret' in parsed &&
          'binding' in parsed &&
          typeof parsed.secret === 'string' &&
          typeof parsed.binding === 'string'
        )
          return { secret: parsed.secret, binding: parsed.binding };
      } catch {
        // Not JSON: the plain secret an older version stored.
      }
      return { secret: plain, binding: undefined };
    },
  };
}
