const HOUR = 3_600_000;

/**
 * When a result last changed, short, as Raycast and Linear say it at a
 * row's end: `5m`, `3h` today, the weekday within a week, `12 Dec` this
 * year, `12 Dec 2025` before. A date ahead (an event) is the day itself.
 */
export function hitDate(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const ago = now.getTime() - at.getTime();
  if (Number.isNaN(ago)) return '';
  const sameDay = at.toDateString() === now.toDateString();
  if (ago >= 0 && ago < HOUR)
    return `${Math.max(1, Math.floor(ago / 60_000))}m`;
  if (ago >= 0 && sameDay) return `${Math.floor(ago / HOUR)}h`;
  if (sameDay) return 'Today';
  const days = Math.abs(ago) / (24 * HOUR);
  if (days < 6) return at.toLocaleDateString(undefined, { weekday: 'short' });
  return at.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}
