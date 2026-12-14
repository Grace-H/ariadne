import { z } from 'zod';
import { NoParams } from './no-params.ts';
import { CalendarEvent, CalendarId, MeetingAlertSetting } from './calendars.ts';

const SnoozeUntil = z.enum(['fiveMinutes', 'start']);
export type SnoozeUntil = z.infer<typeof SnoozeUntil>;

export function snoozeTime(
  until: SnoozeUntil,
  start: string,
  now: Date,
): number {
  return until === 'start' ? Date.parse(start) : now.getTime() + 5 * 60_000;
}

/** Shared by the notification and its keyboard-accessible detail dialog. */
export function snoozeChoices(event: CalendarEvent, now: Date) {
  const { calendarId, id: eventId, start, end } = event;
  const ref = { calendarId, eventId, start };
  return [
    {
      text: 'Snooze 5 min',
      params: { ...ref, until: 'fiveMinutes' as const },
      available: snoozeTime('fiveMinutes', start, now) < Date.parse(end),
    },
    {
      text: 'Snooze until it starts',
      params: { ...ref, until: 'start' as const },
      available: now.getTime() < Date.parse(start),
    },
  ].filter((choice) => choice.available);
}

export const MeetingAlertMethods = {
  'calendars.snoozeAlert': {
    params: z.object({
      calendarId: CalendarId,
      eventId: z.string().max(2000),
      start: z.iso.datetime(),
      until: SnoozeUntil,
    }),
    result: z.null(),
  },
  /** How long before each meeting Ariadne notifies, or null for never. */
  'calendars.alertSetting': {
    params: NoParams,
    result: z.object({ minutes: MeetingAlertSetting }),
  },
  /** Changes how long before each meeting Ariadne notifies. */
  'calendars.setAlertSetting': {
    params: z.object({ minutes: MeetingAlertSetting }),
    result: z.object({ minutes: MeetingAlertSetting }),
  },
  /**
   * The meetings whose notification is due now, each handed out once (also
   * across restarts): timed events on shown calendars that start within
   * the lead time or began moments ago, leaving out those the user
   * declined.
   */
  'calendars.takeAlerts': {
    params: NoParams,
    result: z.array(CalendarEvent),
  },
} as const;

/** Events the host pushes about meeting notifications. */
export const MeetingAlertEvents = [
  /** A meeting's notification is due: take it with `calendars.takeAlerts`. */
  z.object({
    type: z.literal('event'),
    event: z.literal('calendars.alertsDue'),
    data: z.object({}),
  }),
  /** The lead time changed, in this window or another. */
  z.object({
    type: z.literal('event'),
    event: z.literal('calendars.alertSettingChanged'),
    data: z.object({ minutes: MeetingAlertSetting }),
  }),
] as const;
