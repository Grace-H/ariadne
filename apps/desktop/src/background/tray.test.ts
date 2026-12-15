import { describe, expect, it, vi } from 'vitest';
import type { TrayStatus } from './tray-status.ts';

const broken = vi.hoisted(() => ({ tray: false }));
vi.mock('electron', () => ({
  Menu: {},
  nativeTheme: {},
  Tray: class {
    constructor() {
      if (broken.tray) throw new Error('No tray here');
    }
  },
}));
const { trayMenu, tryCreateTray } = await import('./tray.ts');

const quiet: TrayStatus = {
  icon: 'normal',
  tooltip: 'Ariadne',
  needs: [],
  activity: null,
  update: null,
  paused: null,
};
const actions = {
  open: vi.fn(),
  newWindow: vi.fn(),
  openRun: vi.fn(),
  quickCapture: vi.fn(),
  update: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  settings: vi.fn(),
  quit: vi.fn(),
  captureKey: () => 'Alt+Shift+Space',
};
const labels = (status: TrayStatus) =>
  trayMenu(status, actions).map((item) =>
    item.type === 'separator'
      ? '—'
      : `${item.label}${item.enabled === false ? ' (off)' : ''}`,
  );

describe('trayMenu', () => {
  it('starts with the actions alone when nothing needs the user', () => {
    expect(labels(quiet)).toEqual([
      'Open Ariadne',
      'New window',
      'Quick capture',
      '—',
      'Pause notifications',
      'Settings',
      '—',
      'Quit Ariadne',
    ]);
  });

  it('opens, creates a separate window and quits from the menu', () => {
    const menu = trayMenu(quiet, actions);
    for (const label of ['Open Ariadne', 'New window', 'Quit Ariadne'])
      menu
        .find((item) => item.label === label)
        ?.click?.({} as never, undefined, {});
    expect(actions.open).toHaveBeenCalledOnce();
    expect(actions.newWindow).toHaveBeenCalledOnce();
    expect(actions.quit).toHaveBeenCalledOnce();
  });

  it('puts runs, activity and the update first, and opens what is clicked', () => {
    const items = trayMenu(
      {
        ...quiet,
        needs: [{ label: 'Fix & ship needs you', runId: 'r1' }],
        activity: '2 agent runs working',
        update: { label: 'Restart to update to build 9', enabled: true },
      },
      actions,
    );
    expect(items.slice(0, 4).map((item) => item.label ?? '—')).toEqual([
      'Fix && ship needs you',
      '2 agent runs working',
      'Restart to update to build 9',
      '—',
    ]);
    items[0]?.click?.({} as never, undefined, {});
    expect(actions.openRun).toHaveBeenCalledWith('r1');
    items[2]?.click?.({} as never, undefined, {});
    expect(actions.update).toHaveBeenCalled();
  });

  it('offers Resume and says until when while paused', () => {
    expect(
      labels({ ...quiet, paused: 'Notifications paused until 15:00' }).slice(
        4,
        6,
      ),
    ).toEqual([
      'Notifications paused until 15:00 (off)',
      'Resume notifications',
    ]);
  });
});

describe('tryCreateTray', () => {
  it('gives no tray, and says why, when the desktop refuses the icon', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    broken.tray = true;
    try {
      expect(tryCreateTray(actions)).toBeUndefined();
      expect(warn).toHaveBeenCalledWith(
        '[background] could not show the tray icon',
        expect.any(Error),
      );
    } finally {
      broken.tray = false;
      warn.mockRestore();
    }
  });
});
