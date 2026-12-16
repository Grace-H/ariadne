import { expect, it, vi } from 'vitest';
import { createCalendarSource } from './calendar-source.ts';

const today = '2026-12-10';
const tomorrow = '2026-12-11';
const work = { id: 'work', name: 'Work' };
const meeting = { calendarId: work.id, title: 'Planning', start: tomorrow };

function setup() {
  const call = vi.fn();
  const changed = vi.fn();
  const onError = vi.fn();
  const source = createCalendarSource({
    api: { call, onHostEvent: vi.fn() },
    changed,
    onError,
  });
  return { source, call, changed, onError };
}

it('keeps the new day when the previous day fails late', async () => {
  const { source, call, changed, onError } = setup();
  const old = Promise.withResolvers<unknown>();
  call
    .mockResolvedValueOnce([work])
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce([meeting]);
  source.want(today, today);
  await Promise.resolve();
  source.want(tomorrow, tomorrow);
  await Promise.resolve();
  changed.mockClear();
  old.reject(new Error('old day'));
  await Promise.resolve();
  expect(source.events).toEqual([meeting]);
  expect(source.ready).toBe(true);
  expect(source.failed).toBe(false);
  expect(onError).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

it('ignores a late calendar list failure after reconnecting', async () => {
  const { source, call, onError } = setup();
  const old = Promise.withResolvers<unknown>();
  call.mockReturnValueOnce(old.promise).mockResolvedValueOnce([work]);
  source.watch();
  source.pause();
  source.watch();
  await Promise.resolve();
  old.reject(new Error('disconnected'));
  await Promise.resolve();
  expect(source.calendars).toEqual([work]);
  expect(source.failed).toBe(false);
  expect(onError).not.toHaveBeenCalled();
});

it.each(['list', 'events'])(
  'ignores a pending %s failure after leaving Calendar',
  async (kind) => {
    const { source, call, changed, onError } = setup();
    const pending = Promise.withResolvers<unknown>();
    if (kind === 'events') call.mockResolvedValueOnce([work]);
    call.mockReturnValueOnce(pending.promise);
    source.want(today, today);
    await Promise.resolve();
    source.pause();
    changed.mockClear();
    pending.reject(new Error('offline'));
    await Promise.resolve();
    expect(source.failed).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  },
);

it('does not reload a list that arrives while paused', async () => {
  const { source, call, changed } = setup();
  call.mockResolvedValue([work]);
  source.want(today, today);
  source.pause();
  await Promise.resolve();
  expect(call).toHaveBeenCalledTimes(1);
  expect(changed).not.toHaveBeenCalled();
});

it('reports a current failure until the events succeed on retry', async () => {
  const { source, call, onError } = setup();
  const error = new Error('offline');
  call
    .mockResolvedValueOnce([work])
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce([work])
    .mockResolvedValueOnce([meeting]);
  source.want(tomorrow, tomorrow);
  await Promise.resolve();
  await Promise.resolve();
  expect(source.failed).toBe(true);
  expect(onError).toHaveBeenCalledWith(error);
  source.retry();
  expect(source.failed).toBe(true);
  await vi.waitFor(() => expect(source.events).toEqual([meeting]));
  expect(source.failed).toBe(false);
});

it('clears a failed day on navigation but preserves a separate list failure', async () => {
  const { source, call } = setup();
  call
    .mockResolvedValueOnce([work])
    .mockRejectedValueOnce(new Error('day'))
    .mockResolvedValueOnce([meeting])
    .mockRejectedValueOnce(new Error('list'))
    .mockResolvedValueOnce([]);
  source.want(today, today);
  await Promise.resolve();
  await Promise.resolve();
  expect(source.failed).toBe(true);
  source.want(tomorrow, tomorrow);
  await Promise.resolve();
  expect(source.failed).toBe(false);
  source.retry();
  await Promise.resolve();
  source.want(today, today);
  await Promise.resolve();
  expect(source.failed).toBe(true);
});

it('drops pending events when the refreshed list has no calendars', async () => {
  const { source, call, onError } = setup();
  const old = Promise.withResolvers<unknown>();
  call
    .mockResolvedValueOnce([work])
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce([]);
  source.want(today, today);
  await Promise.resolve();
  source.retry();
  await Promise.resolve();
  old.reject(new Error('removed calendar'));
  await Promise.resolve();
  expect(source.calendars).toEqual([]);
  expect(source.ready).toBe(true);
  expect(source.failed).toBe(false);
  expect(onError).not.toHaveBeenCalled();
});

it('shows no error for the old day while the next day is loading', async () => {
  const { source, call } = setup();
  const next = Promise.withResolvers<unknown>();
  call
    .mockResolvedValueOnce([work])
    .mockRejectedValueOnce(new Error('first day'))
    .mockReturnValueOnce(next.promise);
  source.want(today, today);
  await vi.waitFor(() => expect(source.failed).toBe(true));
  source.want(tomorrow, tomorrow);
  expect(source.failed).toBe(false);
  next.resolve([meeting]);
  await vi.waitFor(() => expect(source.events).toEqual([meeting]));
});

it('loads the list when retry is pressed after pausing', async () => {
  const { source, call } = setup();
  call.mockResolvedValue([work]);
  source.watch();
  source.pause();
  source.retry();
  await vi.waitFor(() => expect(source.calendars).toEqual([work]));
});

it('reloads once after a burst of host changes, and not while paused', () => {
  vi.useFakeTimers();
  try {
    let onEvent: (event: { event: string }) => void = () => undefined;
    const call = vi.fn().mockResolvedValue([]);
    const source = createCalendarSource({
      api: {
        call,
        onHostEvent: (handler: unknown) => {
          onEvent = handler as typeof onEvent;
          return () => undefined;
        },
      } as never,
      changed: vi.fn(),
      onError: vi.fn(),
    });
    source.watch();
    expect(call).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) {
      onEvent({ event: 'calendars.changed' });
      vi.advanceTimersByTime(50);
    }
    expect(call).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(call).toHaveBeenCalledTimes(2);
    onEvent({ event: 'calendars.changed' });
    source.pause();
    vi.advanceTimersByTime(500);
    expect(call).toHaveBeenCalledTimes(2);
    onEvent({ event: 'calendars.changed' });
    vi.advanceTimersByTime(500);
    expect(call).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
