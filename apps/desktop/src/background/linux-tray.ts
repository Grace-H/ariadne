import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Most the first window waits to learn whether the desktop has a tray. */
const ASK_MS = 400;

// Electron can construct a Tray even when nothing displays it. Ask the
// session's watcher whether a panel actually hosts StatusNotifierItems.
export function linuxTrayHost(): Promise<boolean> {
  // A hung session bus must not hold back the first window.
  let timer: NodeJS.Timeout;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ASK_MS);
  });
  return Promise.race([asked(), late]).finally(() => clearTimeout(timer));
}

async function asked(): Promise<boolean> {
  const watcher = 'org.kde.StatusNotifierWatcher';
  const options = { timeout: ASK_MS, maxBuffer: 1024 };
  try {
    const { stdout } = await run(
      'dbus-send',
      [
        '--session',
        '--print-reply',
        '--dest=' + watcher,
        '/StatusNotifierWatcher',
        'org.freedesktop.DBus.Properties.Get',
        'string:' + watcher,
        'string:IsStatusNotifierHostRegistered',
      ],
      options,
    );
    return /boolean\s+true\b/.test(stdout);
  } catch {
    // Some desktops ship only the GLib tool.
    try {
      const { stdout } = await run(
        'gdbus',
        [
          'call',
          '--session',
          '--dest',
          watcher,
          '--object-path',
          '/StatusNotifierWatcher',
          '--method',
          'org.freedesktop.DBus.Properties.Get',
          watcher,
          'IsStatusNotifierHostRegistered',
        ],
        options,
      );
      return stdout.includes('<true>');
    } catch {
      // No session bus, watcher or tool: never hide an unreachable window.
      return false;
    }
  }
}
