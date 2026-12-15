import type { Calendar, CalendarEvent } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import type { CommandRegistry } from '../commands/registry.ts';
import { localDay } from '../daily-note.ts';
import type { ShowNotice } from '../notice.ts';
import { callName } from './event-facts.ts';
import { joinCall } from './event-details.ts';

export const JOIN_KEY = 'shift+m';
const JOIN_AHEAD_MINUTES = 10;
const JOIN_AHEAD_MS = JOIN_AHEAD_MINUTES * 60_000;

/**
 * The call to join now: of events with a call link on shown
 * calendars, the one under way that started last, or else the next to
 * start within ten minutes.
 */
export function callToJoin(
  events: readonly CalendarEvent[],
  calendars: readonly Calendar[],
  now: Date,
): CalendarEvent | undefined {
  const shown = new Set(calendars.filter((c) => c.shown).map((c) => c.id));
  const at = now.getTime();
  const until = at + JOIN_AHEAD_MS;
  const calls = events
    .filter((e) => e.callUrl && !e.allDay && shown.has(e.calendarId))
    .sort((a, b) => a.start.localeCompare(b.start));
  const underWay = calls.filter(
    (e) => Date.parse(e.start) <= at && at < Date.parse(e.end),
  );
  return (
    underWay.at(-1) ??
    calls.find((e) => Date.parse(e.start) > at && Date.parse(e.start) <= until)
  );
}

/** Join from any view, including when the next call is just past midnight. */
export function addJoinCommand({
  api,
  commands,
  connected,
  showNotice,
  onError,
  now = () => new Date(),
}: {
  api: Pick<AriadneBridge, 'call' | 'openExternal'>;
  commands: CommandRegistry;
  connected: () => boolean;
  showNotice: ShowNotice;
  onError: (error: unknown) => void;
  now?: () => Date;
}): void {
  async function join(): Promise<void> {
    const start = now();
    const from = localDay(start);
    const to = localDay(new Date(start.getTime() + JOIN_AHEAD_MS));
    const [calendars, events] = await Promise.all([
      api.call('calendars.list', undefined),
      api.call('calendars.events', { from, to }),
    ]);
    const event = callToJoin(events, calendars, now());
    if (!event?.callUrl) {
      showNotice(
        `No meeting with a call link now or in the next ${JOIN_AHEAD_MINUTES} minutes.`,
      );
      return;
    }
    joinCall(api, event, onError);
    showNotice(
      `Opening the ${callName(event.callUrl)} call for ${event.title || 'Busy'}.`,
    );
  }
  commands.add({
    id: 'calendar.join',
    key: JOIN_KEY,
    title: 'Join the meeting under way or next',
    keywords: ['join', 'call', 'meeting', 'teams', 'meet', 'zoom', 'video'],
    enabled: connected,
    run: () => void join().catch(onError),
  });
}
