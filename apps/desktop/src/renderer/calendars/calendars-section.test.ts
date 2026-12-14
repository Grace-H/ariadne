// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import type { Calendar } from '@ariadne/contracts';
import { calendarAlertField } from './meeting-alert-setting.ts';
import type { SettingsContext } from '../settings/settings-section.ts';
import { calendarsSection } from './calendars-section.ts';

const calendar = (name: string): Calendar => ({
  id: name,
  name,
  site: 'outlook.live.com',
  hasLink: true,
  color: 'blue',
  shown: true,
  syncedAt: null,
  problem: null,
  failures: 0,
});

it('flags repeated failures once while Settings is closed and retries only that feed', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  const attention = vi.fn();
  const work = {
    ...calendar('Work'),
    syncedAt: '2026-12-10T08:00:00.000Z',
    problem: 'Could not reach the calendar site.',
    failures: 3,
  };
  let list: Calendar[] = [];
  const call = vi.fn(async (method: string) => {
    if (method === 'calendars.refresh')
      list = [{ ...work, failures: 0, problem: null }, calendar('Home')];
    return list;
  });
  const part = calendarsSection.mount(root, {
    api: { call, onHostEvent: vi.fn() },
    attention,
    connected: () => true,
    onError: vi.fn(),
  } as unknown as SettingsContext);
  try {
    part?.setConnected?.(true);
    await vi.waitFor(() =>
      expect(root.textContent).toContain('No calendars yet.'),
    );
    const reconnect = () => {
      part?.setConnected?.(false);
      part?.setConnected?.(true);
    };
    list = [{ ...work, failures: 2 }, calendar('Home')];
    reconnect();
    await vi.waitFor(() => expect(root.textContent).toContain('Work'));
    expect(root.textContent).toContain('Home');
    expect(attention).not.toHaveBeenCalled();
    list = [work, calendar('Home')];
    reconnect();
    await vi.waitFor(() =>
      expect(attention).toHaveBeenCalledWith('Could not update Work.'),
    );
    list = [
      {
        ...work,
        failures: 4,
        problem: 'Could not reach the calendar site again.',
      },
      calendar('Home'),
    ];
    reconnect();
    await vi.waitFor(() => expect(root.textContent).toContain('site again.'));
    part?.show?.();
    expect(root.textContent).toMatch(/Last updated .*2026.*Could not reach/);
    const retry = root.querySelector<HTMLButtonElement>('button.small')!;
    retry.focus();
    retry.click();
    retry.click();
    expect(call).toHaveBeenCalledWith('calendars.refresh', { id: 'Work' });
    expect(retry.textContent).toBe('Trying…');
    await vi.waitFor(() => expect(retry.hidden).toBe(true));
    expect(attention.mock.calls).toEqual([
      ['Could not update Work.'],
      [undefined],
    ]);
    expect(root.textContent).not.toContain('Could not reach');
    expect(document.activeElement?.id).toBe('manage-calendars');
  } finally {
    document.body.replaceChildren();
  }
});

it('offers the default, explicit times and Off for each calendar', () => {
  const changes: unknown[] = [];
  const field = calendarAlertField(calendar('Work'), (value) => {
    changes.push(value);
    return Promise.resolve();
  });
  const picker = field.querySelector<HTMLButtonElement>('.picker')!;
  expect(picker.value).toBe('default');
  for (const value of ['10', 'off', 'default']) {
    picker.value = value;
    picker.dispatchEvent(new Event('change'));
  }
  expect(changes).toEqual([10, null, 'default']);
});

it('holds the meeting notification fields while one is in use, then draws what waited', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  let list: Calendar[] = [calendar('Work')];
  const call = vi.fn(async () => list);
  const part = calendarsSection.mount(root, {
    api: { call, onHostEvent: vi.fn() },
    attention: vi.fn(),
    connected: () => true,
    onError: vi.fn(),
  } as unknown as SettingsContext);
  try {
    part?.setConnected?.(true);
    const fields = () => root.querySelector<HTMLElement>('#calendar-alerts')!;
    await vi.waitFor(() => expect(fields().textContent).toContain('Work'));
    // A picker mid-edit (here its marker) keeps the fields as they are.
    fields().querySelector('.picker')!.setAttribute('data-armed', 'true');
    list = [calendar('Home')];
    part?.setConnected?.(false);
    part?.setConnected?.(true);
    await vi.waitFor(() => expect(root.textContent).toContain('Home'));
    expect(fields().textContent).toContain('Work');
    expect(fields().textContent).not.toContain('Home');
    fields().querySelector('.picker')!.removeAttribute('data-armed');
    fields().dispatchEvent(new Event('focusout', { bubbles: true }));
    await vi.waitFor(() => expect(fields().textContent).toContain('Home'));
  } finally {
    document.body.replaceChildren();
  }
});
