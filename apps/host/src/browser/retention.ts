import { HISTORY_DAYS } from '@ariadne/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The oldest time history still shows, as an ISO string. */
export function historyCutoff(now: Date): string {
  return new Date(now.getTime() - HISTORY_DAYS * DAY_MS).toISOString();
}
