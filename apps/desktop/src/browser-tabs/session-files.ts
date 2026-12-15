import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { app } from 'electron';
import type { AppWindows } from '../app-windows.ts';
import { readJsonFile, writeTextFile } from '../json-file.ts';
import {
  GET_ON_START_CHANNEL,
  ON_START_CHANNEL,
  SET_ON_START_CHANNEL,
} from './channels.ts';
import { MAX_ENTRY_URL_LENGTH } from './closed-tabs.ts';
import { isOnStart, OnStartStore } from './on-start.ts';
import { MAX_TABS } from './tab-list.ts';
import { WindowSessions } from './session-windows.ts';
import { MAX_SESSION_FILE_CHARS, type SessionStore } from './tab-session.ts';

/** Longest pinned tabs' file of older builds read: `MAX_TABS` long addresses fit. */
const MAX_PINNED_FILE_CHARS = MAX_TABS * (MAX_ENTRY_URL_LENGTH + 100);

/**
 * The browser's tabs, kept in a file for the next start, and Settings ›
 * Browser's On start, which says whether they come back. Made on first use,
 * once the app is ready: the data folder is known only then. `check` throws
 * for a profile that no longer exists.
 */
export function setUpTabSession(
  windows: AppWindows,
  check: (profile: string) => void,
): () => SessionStore {
  let onStart: OnStartStore | undefined;
  const folder = () => app.getPath('userData');
  const choice = () =>
    (onStart ??= new OnStartStore(join(folder(), 'browser-start.json')));
  windows.handle(GET_ON_START_CHANNEL, () => choice().get());
  windows.handle(SET_ON_START_CHANNEL, (_event, value) => {
    if (!isOnStart(value)) throw new Error('Not a choice for the start');
    let saved = true;
    try {
      choice().set(value);
    } catch (error) {
      console.warn('Could not save what the browser shows at start', error);
      saved = false;
    }
    windows.send(ON_START_CHANNEL, value);
    // It only counts at the next start, so a choice not kept does nothing.
    if (!saved)
      throw new Error('Could not save this choice for the next start.');
  });
  // Only the first window can claim the previous run's session. A quit can
  // be cancelled in before-quit, and `app.exit` (an update restarting the
  // app) skips every quit event but not the process's own `exit`.
  const marker = join(folder(), 'browser-running');
  let crashed = existsSync(marker);
  try {
    writeTextFile(marker, 'running');
    process.once('exit', () => {
      try {
        rmSync(marker, { force: true });
      } catch (error) {
        console.warn('Could not mark a clean browser quit', error);
      }
    });
  } catch (error) {
    console.warn('Could not mark the browser as running', error);
  }
  let sessions: WindowSessions | undefined;
  const shared = () => {
    const file = join(folder(), 'browser-tabs.json');
    return (sessions ??= new WindowSessions(
      // Older builds kept only the pinned tabs, in a file of their own,
      // read until this build saved its first tabs.
      () =>
        existsSync(file)
          ? readJsonFile(file, MAX_SESSION_FILE_CHARS)
          : readJsonFile(
              join(folder(), 'browser-pinned-tabs.json'),
              MAX_PINNED_FILE_CHARS,
            ),
      (text) => writeTextFile(file, text),
    ));
  };
  app.once('before-quit', () => sessions?.quitting());
  return () => {
    const unclean = crashed;
    crashed = false;
    const { slot, saved } = shared().claim();
    return {
      unclean,
      load: () => saved,
      save: (text) => shared().save(slot, JSON.parse(text) as unknown),
      release: () => shared().release(slot),
      known(profile) {
        try {
          check(profile);
          return true;
        } catch {
          return false;
        }
      },
      onStart: () => choice().get(),
    };
  };
}
