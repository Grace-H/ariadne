import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, onTestFinished, vi } from 'vitest';
import { executable, linuxLogin, macLogin } from './platform-login.ts';
import { firstWindow } from './start-mode.ts';

it('registers the Mac bundle and distinguishes login from a manual start', () => {
  const setLoginItemSettings = vi.fn();
  const settings: Electron.LoginItemSettings['status'] = 'requires-approval';
  const app = {
    setLoginItemSettings,
    getLoginItemSettings: () => ({
      openAtLogin: false,
      status: settings,
      wasOpenedAtLogin: true,
    }),
  };
  const login = macLogin(app);
  login.set(true, true);
  expect(setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true });
  expect(login.state()).toMatchObject({ on: true, needsApproval: true });
  expect(
    firstWindow({
      supported: true,
      trial: undefined,
      args: [],
      loginInTray: !!login.openedAtLogin?.(),
    }),
  ).toBe('none');
  login.set(false, false);
  expect(setLoginItemSettings).toHaveBeenLastCalledWith({ openAtLogin: false });
});

it.each([true, false])(
  'writes and removes a per-user Linux autostart entry (custom config %s)',
  (custom) => {
    const home = mkdtempSync(join(tmpdir(), 'ariadne-login-'));
    onTestFinished(() => rmSync(home, { recursive: true, force: true }));
    const config = custom ? join(home, 'settings') : 'relative';
    const file = join(
      custom ? config : join(home, '.config'),
      'autostart',
      'dev.ariadne.desktop',
    );
    const login = linuxLogin(home, config, '/Apps/100% ready/ariadne');
    expect(login.state().on).toBe(false);
    login.set(true, true);
    expect(login.state().on).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain(
      'Exec="/Apps/100%% ready/ariadne" --background\n',
    );
    writeFileSync(
      file,
      readFileSync(file, 'utf8') + 'X-GNOME-Autostart-Delay=5\n',
    );
    login.repair?.(false);
    expect(readFileSync(file, 'utf8')).toContain('X-GNOME-Autostart-Delay=5');
    expect(readFileSync(file, 'utf8')).toContain(
      'Exec="/Apps/100%% ready/ariadne"\n',
    );
    writeFileSync(file, '[Desktop Entry]\nHidden=true\n');
    login.repair?.(true);
    expect(login.state().on).toBe(false);
    login.set(false, false);
    expect(() => readFileSync(file)).toThrow(/ENOENT/);
  },
);

it.each([
  ['a percent sign', '/Apps/100%/ariadne', '"/Apps/100%%/ariadne"'],
  ['a double quote', '/Apps/a"b/ariadne', '"/Apps/a\\\\"b/ariadne"'],
  ['a dollar sign', '/Apps/$HOME/ariadne', '"/Apps/\\\\$HOME/ariadne"'],
  ['a backtick', '/Apps/a`b/ariadne', '"/Apps/a\\\\`b/ariadne"'],
  ['a backslash', '/Apps/a\\b/ariadne', '"/Apps/a\\\\\\\\b/ariadne"'],
  ['a space', '/Apps/My App/ariadne', '"/Apps/My App/ariadne"'],
])(
  'quotes a program path with %s as one Exec argument',
  (_name, path, quoted) => {
    expect(executable(path)).toBe(quoted);
  },
);

it.each(['\n', '\r', '\t', '\x00', '\x1b', '\x7f'])(
  'refuses a program path holding the control character %j',
  (char) => {
    expect(() => executable('/Apps/a' + char + 'b/ariadne')).toThrow(
      /Can’t start Ariadne/,
    );
  },
);

it.each([
  ['Hidden=true'],
  ['X-GNOME-Autostart-enabled=false'],
  ['hidden=TRUE'],
])('counts an entry with %s as off, and repair leaves it alone', (line) => {
  const home = mkdtempSync(join(tmpdir(), 'ariadne-login-'));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  const login = linuxLogin(home, undefined, '/Apps/ariadne');
  login.set(true, false);
  const file = join(home, '.config', 'autostart', 'dev.ariadne.desktop');
  const off = readFileSync(file, 'utf8') + line + '\n';
  writeFileSync(file, off);
  expect(login.state().on).toBe(false);
  login.repair?.(true);
  expect(readFileSync(file, 'utf8')).toBe(off);
});

it('repair rewrites only the Exec line and keeps the user’s own keys', () => {
  const home = mkdtempSync(join(tmpdir(), 'ariadne-login-'));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  const login = linuxLogin(home, undefined, '/Apps/ariadne');
  login.set(true, false);
  const file = join(home, '.config', 'autostart', 'dev.ariadne.desktop');
  writeFileSync(
    file,
    '[Desktop Entry]\nExec=/old/place\nX-GNOME-Autostart-Delay=5\nComment=Mine\n',
  );
  login.repair?.(true);
  expect(readFileSync(file, 'utf8')).toBe(
    '[Desktop Entry]\nExec="/Apps/ariadne" --background\nX-GNOME-Autostart-Delay=5\nComment=Mine\n',
  );
});
