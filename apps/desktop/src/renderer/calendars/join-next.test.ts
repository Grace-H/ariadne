// @vitest-environment happy-dom
import type { Calendar, CalendarEvent } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createCommandRegistry } from '../commands/registry.ts';
import { onCommandKey } from '../shell.ts';
import { addJoinCommand, callToJoin } from './join-next.ts';

const work: Calendar = {
  id: '00000000-0000-4000-b000-000000000001',
  name: 'Work',
  site: '',
  hasLink: true,
  color: 'blue',
  shown: true,
  syncedAt: null,
  problem: null,
  failures: 0,
};
const hidden: Calendar = {
  ...work,
  id: '00000000-0000-4000-b000-000000000002',
  shown: false,
};

const NOW = new Date(2026, 11, 10, 10, 30);
const at = (hour: number, minute = 0) =>
  new Date(2026, 11, 10, hour, minute).toISOString();
const event = (
  title: string,
  start: string,
  end: string,
  callUrl: string | null = `https://zoom.us/j/${title}`,
  calendarId = work.id,
): CalendarEvent => ({
  id: title,
  calendarId,
  title,
  location: '',
  attendees: [],
  allDay: false,
  start,
  end,
  callUrl,
  notePageId: null,
});

describe('callToJoin', () => {
  it('takes the call under way that started last', () => {
    const events = [
      event('Long', at(9), at(12)),
      event('Short', at(10), at(11)),
      event('Next', at(11), at(12)),
    ];
    expect(callToJoin(events, [work], NOW)?.title).toBe('Short');
  });

  it('takes a call exactly ten minutes away when none is under way', () => {
    const events = [
      event('Past', at(9), at(10)),
      event('Room only', at(10, 32), at(11), null),
      event('Elsewhere', at(10, 35), at(12), 'https://zoom.us/j/1', hidden.id),
      event('Next', at(10, 40), at(11)),
      event(
        'Tomorrow',
        new Date(2026, 11, 11, 9).toISOString(),
        new Date(2026, 11, 11, 10).toISOString(),
      ),
    ];
    expect(callToJoin(events, [work, hidden], NOW)?.title).toBe('Next');
    expect(callToJoin(events.slice(0, 3), [work, hidden], NOW)).toBeUndefined();
  });
});

describe('the Join command', () => {
  it('opens the call, or says there is none', async () => {
    let events = [event('Sync', at(10), at(11))];
    const commands = createCommandRegistry(onCommandKey);
    const pressJoin = () =>
      document.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'M',
          ctrlKey: true,
          shiftKey: true,
        }),
      );
    let now = NOW;
    const api = {
      call: vi.fn((method: string) =>
        Promise.resolve(method === 'calendars.list' ? [work] : events),
      ),
      openExternal: vi.fn(() => Promise.resolve()),
    };
    const notices: string[] = [];
    addJoinCommand({
      api: api as never,
      commands,
      connected: () => true,
      showNotice: (text) => notices.push(text),
      onError: (error) => {
        throw error;
      },
      now: () => now,
    });
    commands.run('calendar.join');
    await vi.waitFor(() => expect(notices).toHaveLength(1));
    expect(api.openExternal).toHaveBeenCalledWith('https://zoom.us/j/Sync');
    expect(notices[0]).toBe('Opening the Zoom call for Sync.');
    events = [event('Later', at(10, 41), at(11))];
    pressJoin();
    await vi.waitFor(() => expect(notices).toHaveLength(2));
    expect(notices[1]).toBe(
      'No meeting with a call link now or in the next 10 minutes.',
    );
    expect(api.openExternal).toHaveBeenCalledTimes(1);

    now = new Date(at(23, 55));
    events = [event('Late', at(24, 5), at(25))];
    pressJoin();
    await vi.waitFor(() => expect(notices).toHaveLength(3));
    expect(api.call).toHaveBeenCalledWith('calendars.events', {
      from: '2026-12-10',
      to: '2026-12-11',
    });
    expect(api.openExternal).toHaveBeenLastCalledWith('https://zoom.us/j/Late');
  });
});
