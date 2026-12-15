/** Days as `YYYY-MM-DD`, for due dates and the week's edges. */

/** A day as `YYYY-MM-DD` in local time. */
export function localDay(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The Monday and Sunday of the week that holds `today` (`YYYY-MM-DD`). */
export function weekOf(today: string): { start: string; end: string } {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  // Noon UTC keeps the arithmetic clear of daylight saving changes.
  const day = new Date(Date.UTC(y, m - 1, d, 12));
  const fromMonday = (day.getUTCDay() + 6) % 7;
  const shift = (days: number) =>
    new Date(day.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  return { start: shift(-fromMonday), end: shift(6 - fromMonday) };
}
