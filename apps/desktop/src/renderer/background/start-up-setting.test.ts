// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { startUpHelp, startUpSetting } from './start-up-setting.ts';

describe('startUpHelp', () => {
  const state = { on: true, inTray: true, turnedOffInWindows: false };

  it('says how Ariadne starts', () => {
    expect(startUpHelp(state)).toContain('waits in the notification area');
    expect(startUpHelp({ ...state, inTray: false })).toContain(
      'opens its window',
    );
    expect(startUpHelp({ ...state, on: false })).toMatch(/^Off/);
  });

  it('says when Windows turned it off, whatever Ariadne has', () => {
    expect(startUpHelp({ ...state, turnedOffInWindows: true })).toContain(
      'Settings › Apps › Startup',
    );
  });
});

it('offers a visible login on Linux without a tray and keeps the saved preference', () => {
  const { part, draw } = startUpSetting(
    {
      setStartWithWindows: vi.fn(),
      setStartInTray: vi.fn(),
      openStartupApps: vi.fn(),
    },
    {
      commands: { add: vi.fn() },
      reload: vi.fn(),
      drop: vi.fn(),
      onError: vi.fn(),
    },
  );
  const linux = { platform: 'linux', supported: false, closeToTray: true };
  draw(linux);
  expect(part.hidden).toBe(true);
  const startUp = { on: true, inTray: true, turnedOffInWindows: false };
  draw({ ...linux, startUp });
  expect(part.hidden).toBe(false);
  const hidden = part.querySelector<HTMLInputElement>('#start-in-tray');
  expect(hidden?.disabled).toBe(true);
  expect(hidden?.checked).toBe(false);
  expect(part.textContent).toContain('opens its window');
  draw({ ...linux, startUp, supported: true });
  expect(hidden?.disabled).toBe(false);
  expect(hidden?.checked).toBe(true);
});

it('explains Mac approval and where to find the running app', () => {
  const startup = { on: true, inTray: true, turnedOffInWindows: false };
  expect(startUpHelp({ ...startup, needsApproval: true }, 'darwin')).toContain(
    'Login Items',
  );
  expect(startUpHelp(startup, 'darwin')).toContain('menu bar');
});
