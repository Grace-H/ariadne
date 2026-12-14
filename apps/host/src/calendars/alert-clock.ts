import type { HostContext } from '../host-feature.ts';
import { DueClock } from '../due-clock.ts';
import type { MeetingAlerts } from './alerts.ts';
import { shiftDay } from './ics.ts';
import type { CalendarStore } from './store.ts';

export interface AlertClockOptions {
  alerts: MeetingAlerts;
  store: Pick<CalendarStore, 'ranges'>;
  clients: HostContext['clients'];
  now: () => Date;
  /** False in tests, which check for due notifications themselves. */
  timers: boolean;
  closed: () => boolean;
}

/**
 * The clock that tells windows a meeting notification is due, and the
 * loading of the days it looks at: yesterday to tomorrow around `at`, which
 * a recurring meeting needs expanded before it can notify.
 */
export function meetingAlertClock({
  alerts,
  store,
  clients,
  now,
  timers,
  closed,
}: AlertClockOptions): {
  clock: DueClock;
  load: (at: Date) => Promise<void> | undefined;
} {
  const load = (at: Date) => {
    if (alerts.minutes() === null) return undefined;
    const day = at.toISOString().slice(0, 10);
    return store.ranges.load({
      first: shiftDay(day, -1),
      until: shiftDay(day, 2),
    });
  };
  const notifyDue = () =>
    clients.broadcast({
      type: 'event',
      event: 'calendars.alertsDue',
      data: {},
    });
  const clock = new DueClock({
    name: 'meeting alerts',
    isDue: () => {
      const at = now();
      const loading = load(at);
      if (!loading) return alerts.hasDue(at);
      void loading
        .then(() => {
          if (!closed() && alerts.hasDue(now())) notifyDue();
        })
        .catch((error: unknown) =>
          console.warn('[meeting alerts] expansion failed', error),
        );
      return false;
    },
    due: notifyDue,
  });
  if (timers) clock.every();
  return { clock, load };
}
