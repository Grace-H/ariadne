import { readFileSync, rmSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { writeTextFile } from '../json-file.ts';
import type { LoginState } from './login-item.ts';
import { BACKGROUND_ARG } from './start-mode.ts';

export interface PlatformLogin {
  state(): LoginState & { needsApproval?: boolean };
  set(on: boolean, inTray: boolean): void;
  repair?(inTray: boolean): void;
  openedAtLogin?(): boolean;
}

// macOS registers the app bundle, without arguments. Decide whether to
// show a window at launch, leaving the user's Login Items approval alone.
export function macLogin(app: {
  getLoginItemSettings(): Pick<
    Electron.LoginItemSettings,
    'status' | 'openAtLogin' | 'wasOpenedAtLogin'
  >;
  setLoginItemSettings(settings: { openAtLogin: boolean }): void;
}): PlatformLogin {
  return {
    state() {
      const { openAtLogin, status } = app.getLoginItemSettings();
      const needsApproval = status === 'requires-approval';
      return {
        on: openAtLogin || needsApproval,
        needsApproval,
        turnedOffInWindows: false,
      };
    },
    set: (openAtLogin) => app.setLoginItemSettings({ openAtLogin }),
    openedAtLogin: () => app.getLoginItemSettings().wasOpenedAtLogin,
  };
}

// Desktop entries unescape strings before interpreting Exec quoting and
// percent field codes. Quote the executable as one argument at both layers.
export function executable(path: string): string {
  if ([...path].some((char) => char <= '\x1f' || char === '\x7f'))
    throw new Error('Can’t start Ariadne from this path at login.');
  // One pass per character, so nothing is escaped twice by accident: the
  // Exec quoting backslash and the string layer's own backslash are both
  // written here (`"` becomes `\\"`, a backslash four of them).
  const quoted = path.replace(/["$`\\%]/g, (char) => {
    if (char === '%') return '%%';
    return char === '\\' ? '\\\\\\\\' : '\\\\' + char;
  });
  return '"' + quoted + '"';
}

export function linuxLogin(
  home: string,
  config: string | undefined,
  program: string,
): PlatformLogin {
  const root = config && isAbsolute(config) ? config : join(home, '.config');
  const file = join(root, 'autostart', 'dev.ariadne.desktop');
  function read(): string | undefined {
    try {
      return readFileSync(file, 'utf8');
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        return undefined;
      throw error;
    }
  }
  function enabled(entry: string | undefined): entry is string {
    return (
      !!entry &&
      !/^(?:Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/im.test(entry)
    );
  }
  function command(inTray: boolean): string {
    const args = inTray ? ' ' + BACKGROUND_ARG : '';
    return 'Exec=' + executable(program) + args;
  }
  function entry(inTray: boolean): string {
    return [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Ariadne',
      command(inTray),
      'Terminal=false',
      '',
    ].join('\n');
  }
  return {
    state: () => ({ on: enabled(read()), turnedOffInWindows: false }),
    set(on, inTray) {
      if (on) writeTextFile(file, entry(inTray));
      else rmSync(file, { force: true });
    },
    repair(inTray) {
      const current = read();
      if (!enabled(current)) return;
      // Preserve desktop-specific settings the user may have added.
      const next = current.replace(/^Exec=.*$/m, () => command(inTray));
      if (current !== next) writeTextFile(file, next);
    },
  };
}
