import { app, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import type { AppWindows } from '../app-windows.ts';
import {
  OPEN_STARTUP_APPS_CHANNEL,
  SET_START_IN_TRAY_CHANNEL,
  SET_START_WITH_WINDOWS_CHANNEL,
  type StartUpState,
} from './channels.ts';
import { linuxLogin, macLogin, type PlatformLogin } from './platform-login.ts';
import { LoginItem } from './login-item.ts';
import { loginSystem } from './login-system.ts';
import type { BackgroundSettings } from './store.ts';

/** Windows' Settings › Apps › Startup, where the user turns startup apps on and off. */
const STARTUP_APPS = 'ms-settings:startupapps';

/**
 * Open at login: the login item, its two
 * settings and the link to Windows' Startup apps. Nothing where Ariadne
 * can't start at sign-in.
 */
export function setUpStartUp(options: {
  windows: AppWindows;
  settings: () => BackgroundSettings;
  save: (change: Partial<BackgroundSettings>) => void;
  /** Something the windows show changed. */
  changed: () => void;
}): {
  /** The setting for `BackgroundState`; empty where it isn't offered. */
  state(): { startUp?: StartUpState };
  /** Repairs moved entries and reports a macOS login launch without a window. */
  start(): boolean;
} {
  const { windows, settings, save, changed } = options;
  const login = getLogin();

  function getLogin(): PlatformLogin | undefined {
    // The login entry names `process.execPath`, which is stable while the
    // Linux build is an unpacked folder. A packaged format that runs from a
    // mounted or temporary path (AppImage) needs its own path here first.
    if (app.isPackaged && process.platform === 'darwin') return macLogin(app);
    if (app.isPackaged && process.platform === 'linux')
      return linuxLogin(
        app.getPath('home'),
        process.env.XDG_CONFIG_HOME,
        process.execPath,
      );
    const system = loginSystem(
      process.env,
      join(app.getPath('userData'), 'login-item-stand-in.json'),
    );
    return (
      system &&
      new LoginItem({
        system,
        program: process.execPath,
        known: () => settings().loginPath,
        remember: (program) => save({ loginPath: program }),
      })
    );
  }

  /** Runs a change to the login item, saying what went wrong to the window. */
  const write = (change: () => void) => {
    if (!login) throw new Error('Ariadne can’t open at login here');
    change();
    changed();
  };
  windows.handle(SET_START_WITH_WINDOWS_CHANNEL, (_event, on) => {
    if (typeof on !== 'boolean') throw new Error('Not a setting');
    write(() => login?.set(on, settings().startInTray));
  });
  windows.handle(SET_START_IN_TRAY_CHANNEL, (_event, inTray) => {
    if (typeof inTray !== 'boolean') throw new Error('Not a setting');
    write(() => {
      login?.repair?.(inTray);
      save({ startInTray: inTray });
    });
  });
  ipcMain.on(OPEN_STARTUP_APPS_CHANNEL, (event) => {
    if (!windows.isOwnFrame(event.senderFrame)) return;
    if (process.platform !== 'win32') return;
    shell.openExternal(STARTUP_APPS).catch((error: unknown) => {
      console.warn('[background] could not open Startup apps', error);
    });
  });

  return {
    state: () => {
      if (!login) return {};
      try {
        return {
          startUp: { ...login.state(), inTray: settings().startInTray },
        };
      } catch (error) {
        console.warn('[background] could not read the login item', error);
        return {};
      }
    },
    start() {
      try {
        login?.repair?.(settings().startInTray);
        return settings().startInTray && !!login?.openedAtLogin?.();
      } catch (error) {
        console.warn('[background] could not repair the login item', error);
        return false;
      }
    },
  };
}
