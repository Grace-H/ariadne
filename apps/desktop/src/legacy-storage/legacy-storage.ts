import { app, BrowserWindow, ipcMain, type WebFrameMain } from 'electron';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  LEGACY_STORAGE_CHANNEL,
  LEGACY_STORAGE_DONE_CHANNEL,
} from './channels.ts';

/** Longest wait for the old origin's page to hand over its settings. */
const READ_MS = 3000;

/** Starts that may fail to read the old settings before they are let go. */
const MAX_TRIES = 3;

/** How long a copy waits for Chromium to write the new storage to disk. */
const FLUSH_MS = 15_000;

/**
 * The windows used to load from a file, so their saved settings (sidebar
 * widths, filters, tips seen, unsent drafts) sit under the `file://` origin;
 * they now load from `ariadne-app://app` (`app-origin.ts`), which starts
 * empty. Once, on the first start after that change, a hidden page reads the
 * old origin's settings and keeps them in the user's data folder until a
 * window has copied them over (`applyLegacyStorage`, in the preload).
 */
class LegacyStorage {
  readonly #marker: string;
  readonly #saved: string;
  readonly #hasStorage: string;
  readonly #userData: string;

  readonly #appFolder: string;

  constructor(userData: string, appFolder: string) {
    this.#appFolder = appFolder;
    this.#userData = userData;
    this.#marker = join(userData, 'local-storage-moved');
    this.#saved = join(userData, 'legacy-local-storage.json');
    this.#hasStorage = join(userData, 'Local Storage');
  }

  /** Reads the old origin's settings, the first time only. */
  async keep(): Promise<void> {
    if (existsSync(this.#marker)) return;
    // A fresh install has nothing to move.
    if (existsSync(this.#hasStorage)) {
      try {
        const saved = await this.#readOldOrigin();
        if (saved) writeFileSync(this.#saved, saved);
      } catch (error) {
        // Try again at the next start, a few times, then let them go.
        console.error('Could not read the old window settings:', error);
        if (this.#countTry() < MAX_TRIES) return;
      }
    }
    writeFileSync(this.#marker, new Date().toISOString());
  }

  #countTry(): number {
    const file = join(this.#userData, 'local-storage-tries');
    let tries = 1;
    try {
      tries = Number(readFileSync(file, 'utf8')) + 1;
    } catch {
      // The first try.
    }
    writeFileSync(file, String(tries));
    return tries;
  }

  /** The settings waiting to be copied, as JSON, or undefined. */
  pending(): string | undefined {
    try {
      return readFileSync(this.#saved, 'utf8');
    } catch {
      return undefined;
    }
  }

  /** The windows asking for and acknowledging them; `own` says who may. */
  serve(own: (frame: WebFrameMain | null) => boolean): void {
    ipcMain.on(LEGACY_STORAGE_CHANNEL, (event) => {
      const saved = own(event.senderFrame) ? this.pending() : undefined;
      event.returnValue = saved ?? null;
    });
    ipcMain.on(LEGACY_STORAGE_DONE_CHANNEL, (event) => {
      // Chromium writes the copied settings to disk a few seconds later: a
      // crash before then must find them still here.
      if (own(event.senderFrame))
        setTimeout(
          () => rmSync(this.#saved, { force: true }),
          FLUSH_MS,
        ).unref();
    });
  }

  async #readOldOrigin(): Promise<string | undefined> {
    const window = new BrowserWindow({
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true },
    });
    try {
      // Any file page shares the `file://` origin the window used to have.
      await window.loadFile(join(this.#appFolder, 'theme.css'));
      const read = window.webContents.executeJavaScript(
        'JSON.stringify(Object.fromEntries(Object.entries(localStorage)))',
      );
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timed out')), READ_MS);
      });
      const saved: unknown = await Promise.race([read, late]).finally(() =>
        clearTimeout(timer),
      );
      return typeof saved === 'string' && saved !== '{}' ? saved : undefined;
    } finally {
      window.destroy();
    }
  }
}

/** Before any window opens: its page's first settings come from the old origin. */
export async function keepLegacyStorage(
  own: (frame: WebFrameMain | null) => boolean,
): Promise<void> {
  const legacy = new LegacyStorage(
    app.getPath('userData'),
    import.meta.dirname,
  );
  legacy.serve(own);
  await legacy.keep();
}
