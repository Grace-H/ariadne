/** Comparing release numbers, for the update flow and the host it talks to. */

/**
 * Whether `version` should replace `than` as the build on offer: newer, or
 * different when either cannot be read as a release number.
 */
export function isNewerVersion(version: string, than: string): boolean {
  return version !== than && !isOlderVersion(version, than);
}

/**
 * Whether `version` is a real release older than `than` (`0.1.89` before
 * `0.1.92`). A dev host's `0.0.0` and anything unreadable are not.
 */
export function isOlderVersion(version: string, than: string): boolean {
  const parse = (value: string) =>
    /^\d+\.\d+\.\d+$/.test(value) ? value.split('.').map(Number) : undefined;
  const a = parse(version);
  const b = parse(than);
  if (!a || !b || version === '0.0.0') return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i]! < b[i]!;
  }
  return false;
}
