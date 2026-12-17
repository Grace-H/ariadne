// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chips,
  input,
  kindTab,
  methods,
  press,
  setUp,
} from './search-palette-test-setup.ts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('calendar events in search', () => {
  const review = {
    calendarId: 'work',
    id: 'review/1',
    title: 'Design review',
    start: new Date(2026, 11, 14, 9, 30).toISOString(),
    end: new Date(2026, 11, 14, 10).toISOString(),
    allDay: false,
    location: 'Studio',
    callUrl: 'https://zoom.us/j/123456789',
  };

  it('shows the local day, time and place in mixed results and opens the occurrence', async () => {
    const t = setUp();
    t.answers['calendars.search'] = [review];
    await t.type('design');
    expect(t.sources).toHaveBeenCalledWith('calendars.search', {
      query: 'design',
      limit: 5,
    });
    expect(t.rows()[1]).toMatch(/Design review.*14.*9:30.*Studio/);
    await press('ArrowDown');
    await press('Enter');
    expect(t.openEvent).toHaveBeenCalledWith(review);
    expect(t.openExternal).not.toHaveBeenCalled();
  });

  it('narrows to events and joins by key or pointer without opening details', async () => {
    const t = setUp();
    t.answers['calendars.search'] = [review];
    await t.type('events: review');
    expect(kindTab()).toBe('Calendar');
    expect(chips()).toEqual([]);
    expect(t.sources).toHaveBeenCalledWith('calendars.search', {
      query: 'review',
      limit: 50,
    });
    await press('Enter', { altKey: true });
    expect(t.openExternal).toHaveBeenCalledWith(review.callUrl);
    await t.type('event:');
    const join = document.querySelector('.hit-join')!;
    for (const type of ['mousedown', 'mouseup'])
      join.dispatchEvent(new MouseEvent(type, { bubbles: true }));
    expect(t.openExternal).toHaveBeenCalledTimes(2);
    expect(t.openEvent).not.toHaveBeenCalled();
  });

  it('drops removed events while open, keeps the selection and ignores older answers', async () => {
    const t = setUp();
    const trip = {
      ...review,
      id: 'trip',
      title: 'Trip',
      allDay: true,
      start: '2026-12-21',
      end: '2026-12-22',
      callUrl: null,
    };
    t.answers['calendars.search'] = [review, trip];
    await t.type('event:');
    expect(t.rows()[1]).toContain('all day');
    await press('ArrowDown');
    const old = Promise.withResolvers<unknown>();
    t.answers['calendars.search'] = old.promise;
    t.changed();
    t.answers['calendars.search'] = [trip];
    t.changed();
    await vi.advanceTimersByTimeAsync(1);
    old.resolve([review, trip]);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.rows()).toHaveLength(1);
    expect(document.querySelector('.hit-join')).toBeNull();
    expect(document.activeElement).toBe(input());
    await press('Enter');
    expect(t.openEvent).toHaveBeenCalledWith(trip);
    t.call.mockClear();
    t.sources.mockClear();
    t.changed();
    expect(t.call).not.toHaveBeenCalled();
  });

  it('keeps a related page selected when a calendar refreshes', async () => {
    const t = setUp();
    t.answers['calendars.search'] = [review];
    t.answers['search.meaning'] = {
      state: 'ready',
      hits: [{ kind: 'page', id: 'notes', title: 'Notes', snippet: '' }],
    };
    await t.type('design');
    // The related page sits in Pages, after the top result.
    await press('ArrowDown');
    t.call.mockClear();
    t.sources.mockClear();
    t.answers['calendars.search'] = [];
    t.changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(
      document.querySelector('[role=option][aria-selected=true]')?.textContent,
    ).toContain('Notes');
    expect(methods(t.call)).not.toContain('search.meaning');
  });

  it('refreshes only the event rows, and keeps them when that fails', async () => {
    const t = setUp();
    t.answers['calendars.search'] = [review];
    await t.type('review');
    t.call.mockClear();
    t.sources.mockClear();
    t.answers['calendars.search'] = Promise.reject(new Error('host busy'));
    t.changed();
    await vi.advanceTimersByTimeAsync(100);
    expect(methods(t.sources)).toEqual(['calendars.search']);
    expect(
      t.rows().filter((row) => row.includes('Design review')),
    ).toHaveLength(1);
    expect(t.shell.showError).not.toHaveBeenCalled();
  });

  it('asks again when a calendar changes before the first answer', async () => {
    const t = setUp();
    const first = Promise.withResolvers<unknown>();
    t.answers['calendars.search'] = first.promise;
    await t.type('event:');
    t.answers['calendars.search'] = [];
    t.changed();
    await vi.advanceTimersByTimeAsync(1);
    first.resolve([review]);
    await vi.advanceTimersByTimeAsync(1);
    expect(t.rows()).toHaveLength(0);
  });

  it('says when Alt+Enter finds no call to join', async () => {
    const t = setUp();
    t.answers['calendars.search'] = [{ ...review, callUrl: null }];
    await t.type('event:');
    await press('Enter', { altKey: true });
    expect(t.openExternal).not.toHaveBeenCalled();
    expect(document.querySelector('.palette-note')?.textContent).toContain(
      'no call link',
    );
    expect(t.rows()).toHaveLength(1);
  });

  it('explains why a project excludes calendar events', async () => {
    const t = setUp();
    await t.type('event: #ember run review');
    // Only the other kinds' counts are asked for.
    expect(methods(t.sources)).not.toContain('calendars.search');
    expect(document.querySelector('.palette-empty')?.textContent).toContain(
      'Events have no project',
    );
  });
});
