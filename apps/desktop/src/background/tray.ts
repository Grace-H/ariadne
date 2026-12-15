import {
  Menu,
  nativeTheme,
  nativeImage,
  Tray,
  type MenuItemConstructorOptions,
} from 'electron';
import { join } from 'node:path';
import {
  PAUSE_CHOICES,
  pauseChoiceLabel,
  type PauseChoice,
} from '../notices/pause-rules.ts';
import type { TrayIcon, TrayStatus } from './tray-status.ts';

/** What the tray icon and its menu do. */
export interface TrayActions {
  /** Shows Ariadne's window, from the tray or anew. */
  open(): void;
  newWindow(): void;
  /** Brings a window forward on run `runId`. */
  openRun(runId: string): void;
  quickCapture(): void;
  /** Starts the offered update: downloads if needed, installs, restarts. */
  update(): void;
  pause(choice: PauseChoice): void;
  resume(): void;
  /** Opens Settings › Background. */
  settings(): void;
  /** Quits for real, asking first while agent runs work. */
  quit(): void;
  /** The quick capture hotkey (an Electron accelerator); null when off. */
  captureKey(): string | null;
}

const QUIET: TrayStatus = {
  icon: 'normal',
  tooltip: 'Ariadne',
  needs: [],
  activity: null,
  update: null,
  paused: null,
};

/**
 * The icon in the notification area while Ariadne runs (epic #1012): a click
 * opens Ariadne. Its menu starts with what needs the user (#1043): runs that
 * wait, what works, the next reminder and a ready update, then Open Ariadne,
 * Quick capture, Pause notifications, Settings and Quit Ariadne. The icon
 * carries a red dot while something needs the user and is grey while the
 * background service restarts; each is a one-colour glyph drawn for the
 * taskbar's own theme (`icon/make-icon.mjs`), which on Windows can differ
 * from the apps'. `show` takes a new status and rebuilds only when it
 * changed; `refresh` when the quick capture hotkey changes.
 */
export function createTray(actions: TrayActions): {
  show(status: TrayStatus): void;
  refresh(): void;
  destroy(): void;
} {
  let status = QUIET;
  let shownKey = '';
  const tray = new Tray(trayImage(status.icon));
  tray.setToolTip(status.tooltip);
  // On macOS a click opens the menu itself.
  if (process.platform !== 'darwin') tray.on('click', () => actions.open());

  const refresh = () => {
    tray.setContextMenu(Menu.buildFromTemplate(trayMenu(status, actions)));
  };
  const followTheme = () => tray.setImage(trayImage(status.icon));
  nativeTheme.on('updated', followTheme);
  refresh();

  return {
    show(next) {
      // The pause's labels name the time of day, which moves on.
      const key = JSON.stringify([next, pauseLabels()]);
      if (key === shownKey) return;
      const iconChanged = next.icon !== status.icon;
      shownKey = key;
      status = next;
      if (iconChanged) followTheme();
      tray.setToolTip(next.tooltip);
      refresh();
    },
    refresh,
    destroy() {
      nativeTheme.off('updated', followTheme);
      tray.destroy();
    },
  };
}

/**
 * The tray icon, or undefined when the desktop refuses it: the caller then
 * runs without one and the window opens as usual.
 */
export function tryCreateTray(
  actions: TrayActions,
): ReturnType<typeof createTray> | undefined {
  try {
    return createTray(actions);
  } catch (error) {
    console.warn('[background] could not show the tray icon', error);
    return undefined;
  }
}

export function trayMenu(
  status: TrayStatus,
  actions: TrayActions,
): MenuItemConstructorOptions[] {
  const top: MenuItemConstructorOptions[] = [
    ...status.needs.map((line) => ({
      label: menuText(line.label),
      click: () => actions.openRun(line.runId),
    })),
    ...(status.activity
      ? [{ label: menuText(status.activity), enabled: false }]
      : []),
    ...(status.update
      ? [
          {
            label: status.update.label,
            enabled: status.update.enabled,
            click: () => actions.update(),
          },
        ]
      : []),
  ];
  const key = actions.captureKey();
  return [
    ...top,
    ...(top.length ? [{ type: 'separator' as const }] : []),
    { label: 'Open Ariadne', click: () => actions.open() },
    { label: 'New window', click: () => actions.newWindow() },
    {
      label: 'Quick capture',
      // Shown only: the hotkey is global and registered on its own.
      ...(key ? { accelerator: key, registerAccelerator: false } : {}),
      click: () => actions.quickCapture(),
    },
    { type: 'separator' },
    ...(status.paused
      ? [
          { label: status.paused, enabled: false },
          { label: 'Resume notifications', click: () => actions.resume() },
        ]
      : [
          {
            label: 'Pause notifications',
            submenu: PAUSE_CHOICES.map((choice) => ({
              label: pauseChoiceLabel(choice, new Date()),
              click: () => actions.pause(choice),
            })),
          },
        ]),
    { label: 'Settings', click: () => actions.settings() },
    { type: 'separator' },
    { label: 'Quit Ariadne', click: () => actions.quit() },
  ];
}

function pauseLabels(): string[] {
  return PAUSE_CHOICES.map((choice) => pauseChoiceLabel(choice, new Date()));
}

/** Menus read `&` as an access key on Windows and Linux: keep it as text. */
function menuText(text: string): string {
  return text.replaceAll('&', '&&');
}

/** The glyph for the state and the taskbar's theme: .ico on Windows, .png elsewhere. */
function trayImage(state: TrayIcon): string | Electron.NativeImage {
  const windows = process.platform === 'win32';
  const dark = windows
    ? nativeTheme.shouldUseDarkColorsForSystemIntegratedUI
    : nativeTheme.shouldUseDarkColors;
  const suffix = state === 'normal' ? '' : `-${state}`;
  const file = join(
    import.meta.dirname,
    `tray-${dark ? 'dark' : 'light'}${suffix}.${windows ? 'ico' : 'png'}`,
  );
  if (process.platform !== 'darwin') return file;
  const image = nativeImage.createFromPath(file).resize({ width: 18 });
  // Let macOS match the menu bar even over a light or dark wallpaper.
  image.setTemplateImage(state !== 'attention');
  return image;
}
