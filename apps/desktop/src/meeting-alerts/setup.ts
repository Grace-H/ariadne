import { callServiceOf, snoozeChoices } from '@ariadne/contracts';
import type { HostClient } from '../host-client.ts';
import type { Notifier } from '../notices/shown.ts';
import { takeWhenDue } from '../notices/take-due.ts';
import { OPEN_EVENT_CHANNEL } from './channels.ts';
import { meetingNotice } from './notice.ts';

export interface MeetingAlertsSetup {
  client: Pick<HostClient, 'call' | 'onEvent' | 'onState'>;
  notifier: Notifier;
  /** Opens a call link in the default browser, which hands it to its app. */
  openCall: (url: string) => void;
  now?: () => Date;
}

/**
 * A desktop notification before each meeting, under the same switch as
 * agent runs and task reminders. The host says when one is due and hands
 * each out once. **Join** opens the call where the system shows buttons; a
 * click shows the meeting's details, where Join is the first button.
 */
export function setUpMeetingAlerts({
  client,
  notifier,
  openCall,
  now = () => new Date(),
}: MeetingAlertsSetup): void {
  takeWhenDue({
    client,
    name: 'meeting alerts',
    dueEvent: 'calendars.alertsDue',
    take: () => client.call('calendars.takeAlerts', undefined),
    show: (event) => {
      const { callUrl } = event;
      const at = now();
      const target = {
        channel: OPEN_EVENT_CHANNEL,
        id: JSON.stringify({
          calendarId: event.calendarId,
          id: event.id,
          start: event.start,
        }),
      };
      const actions = snoozeChoices(event, at).map(({ text, params }) => ({
        text,
        run: () => {
          client
            .call('calendars.snoozeAlert', params)
            .catch((error: unknown) => {
              console.warn('[meeting alerts] snooze failed', error);
              notifier.notify(
                `meeting:${event.calendarId}/${event.id}`,
                {
                  title: 'Could not snooze meeting',
                  body: 'Open the meeting to try again.',
                },
                target,
              );
            });
        },
      }));
      if (callUrl && callServiceOf(callUrl))
        actions.unshift({ text: 'Join', run: () => openCall(callUrl) });
      notifier.notify(
        `meeting:${event.calendarId}/${event.id}`,
        // Held by a pause past its start, it no longer helps.
        { ...meetingNotice(event, at), staleAt: event.start },
        target,
        ...actions,
      );
    },
  });
}
