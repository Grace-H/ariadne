import { spawn as spawnProcess, type SpawnOptions } from 'node:child_process';
import { fetchGoodInstaller, findGoodInstaller } from './good-installer.ts';
import type { Fetch } from './release-assets.ts';
import { removeTrial, writeTrial } from './update-rollback.ts';

/** How to run the rollback watchdog from outside the install folder. */
export interface WatchdogRuntime {
  /** Electron's executable in a copy of the app, run in Node mode. */
  nodePath: string;
  /** `rollback-watchdog.mjs` in that copy. */
  script: string;
}

/**
 * How long Update now waits for this build's installer to come down before
 * it asks the user instead: the download goes on, and a new click waits again.
 */
const FETCH_WAIT_MS = 2 * 60_000;

/** Why this build could not come back, in words that follow "by itself:". */
export const NO_INSTALLER_PUBLISHED =
  "this build's installer is no longer published";
export const NO_INSTALLER_DOWNLOADED =
  "this build's installer could not be downloaded";
export const INSTALLER_STILL_DOWNLOADING =
  "this build's installer is still downloading";
export const NO_WATCHDOG =
  'the helper that would put it back could not be set up';

type Fetched = 'kept' | 'gone' | 'failed';

/** The parts of the watchdog's `ChildProcess` this uses. */
interface WatchdogProcess {
  once(event: 'spawn', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  unref(): void;
}

export interface WayBackOptions {
  version: string;
  /** Where this build's installer is kept. */
  goodDir: string;
  trialFile: string;
  /** Where to run the watchdog from, made on demand. */
  watchdog: () => Promise<WatchdogRuntime | undefined>;
  /** The repository whose releases hold the installers. */
  owner: string;
  repo: string;
  fetch: Fetch;
  /** For tests. */
  spawn?: (
    command: string,
    args: string[],
    options: SpawnOptions,
  ) => WatchdogProcess;
  fetchWaitMs?: number;
}

/**
 * The way back from an update: this build's installer, kept outside the
 * install folder, and the watchdog that runs it if the new build fails to
 * start (`update-rollback.ts`). Checked before anything closes for an
 * update, armed right before the installer runs.
 */
export class WayBack {
  readonly #options: WayBackOptions;
  #fetching: Promise<Fetched> | undefined;

  constructor(options: WayBackOptions) {
    this.#options = options;
  }

  /**
   * A build installed by hand has no download to keep: fetches its installer
   * from its release, so its first update has a way back. Shares a fetch on
   * its way.
   */
  ensureInstaller(): Promise<Fetched> {
    const { version, goodDir, owner, repo, fetch } = this.#options;
    if (findGoodInstaller(goodDir, version)) return Promise.resolve('kept');
    this.#fetching ??= fetchGoodInstaller({
      version,
      goodDir,
      owner,
      repo,
      fetch,
    })
      .then((path): Fetched => (path ? 'kept' : 'gone'))
      .catch((error: unknown): Fetched => {
        console.warn("[updates] could not fetch this build's installer", error);
        return 'failed';
      })
      .finally(() => {
        this.#fetching = undefined;
      });
    return this.#fetching;
  }

  /**
   * Undefined when this build could come back if the next one fails to
   * start, else why not. Fetches the installer if it is missing, for a
   * while.
   */
  async check(): Promise<string | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<'waiting'>((resolve) => {
      timer = setTimeout(
        () => resolve('waiting'),
        this.#options.fetchWaitMs ?? FETCH_WAIT_MS,
      );
    });
    const fetched = await Promise.race([this.ensureInstaller(), waited]);
    clearTimeout(timer);
    if (fetched === 'waiting') return INSTALLER_STILL_DOWNLOADING;
    if (fetched === 'gone') return NO_INSTALLER_PUBLISHED;
    if (fetched === 'failed') return NO_INSTALLER_DOWNLOADED;
    try {
      if (await this.#options.watchdog()) return undefined;
    } catch (error) {
      console.warn('[updates] the rollback watchdog cannot run', error);
    }
    return NO_WATCHDOG;
  }

  /**
   * Right before the installer runs: records the trial of `to` and starts
   * the watchdog. Resolves once the watchdog runs; throws when it cannot.
   */
  async arm(to: string, { inTray }: { inTray: boolean }): Promise<void> {
    const { version, goodDir, trialFile } = this.#options;
    const installer = findGoodInstaller(goodDir, version);
    if (!installer) throw new Error(`No installer of ${version} to go back to`);
    const watchdog = await this.#options.watchdog();
    if (!watchdog) throw new Error('No place to run the watchdog from');
    writeTrial(trialFile, {
      from: version,
      to,
      installer,
      startedAt: Date.now(),
      state: 'installing',
      ...(inTray ? { inTray: true } : {}),
    });
    const spawn = this.#options.spawn ?? spawnProcess;
    let child: WatchdogProcess;
    try {
      child = spawn(watchdog.nodePath, [watchdog.script, trialFile], {
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        // Outlives the app and the installer that replaces it.
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
    } catch (error) {
      removeTrial(trialFile);
      throw error;
    }
    await new Promise<void>((resolve, reject) => {
      let started = false;
      child.once('spawn', () => {
        started = true;
        resolve();
      });
      child.on('error', (error) => {
        console.warn('[updates] the rollback watchdog failed', error);
        if (started) return;
        removeTrial(trialFile);
        reject(error);
      });
    });
    child.unref();
  }

  /** The installer did not take over: call the trial off. */
  disarm(): void {
    removeTrial(this.#options.trialFile);
  }
}
