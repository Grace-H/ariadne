/**
 * Copies the settings the window saved while its page came from a file (its
 * `localStorage`) into the storage of its new origin, `ariadne-app://app`
 * (#1377). Keys the new origin already holds win: they are newer.
 */
export function applyLegacyStorage(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  saved: unknown,
): void {
  if (typeof saved !== 'object' || saved === null) return;
  for (const [key, value] of Object.entries(saved)) {
    if (typeof value !== 'string' || storage.getItem(key) !== null) continue;
    try {
      storage.setItem(key, value);
    } catch {
      // Storage is full: the rest would not fit either.
      return;
    }
  }
}
