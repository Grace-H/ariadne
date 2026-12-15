import { listen, type RendererIpc } from './bridge-ipc.ts';
import type { UpdateState } from './update-state.ts';

/** Main sends `UpdateState` to windows; undefined state means no updates here. */
export const UPDATE_STATE_CHANNEL = 'ariadne:update-state';
export const GET_UPDATE_STATE_CHANNEL = 'ariadne:get-update-state';
/**
 * A window asks to check for updates (`'check'`), to update now (`'update'`),
 * or to install without a way back (`'update-anyway'`), naming the build it
 * shows for the last two.
 */
export const UPDATE_ACTION_CHANNEL = 'ariadne:update-action';
/** A window asks for the changelog published with a build's release. */
export const RELEASE_CHANGELOG_CHANNEL = 'ariadne:release-changelog';
/** A window says how its start goes (`WindowStart`): an update's trial waits on it. */
export const WINDOW_START_CHANNEL = 'ariadne:window-start';

/**
 * A step of a window's start: `shell`, its views are made; `workspace`, it
 * read the workspace's projects and pages; `error`, an error got out while
 * it started.
 */
export type WindowStart =
  | { step: 'shell' }
  | { step: 'workspace' }
  | { step: 'error'; message: string };

export interface UpdateApi {
  /** The update flow's state, or undefined where this build cannot update. */
  getUpdateState(): Promise<UpdateState | undefined>;
  onUpdateState(listener: (state: UpdateState) => void): () => void;
  /** Tells main how this window's start goes. */
  reportStart(step: WindowStart): void;
  /** Checks for a newer build now. */
  checkForUpdates(): Promise<void>;
  /**
   * Downloads and installs `version`, the build the line shows, then
   * restarts. `anyway` installs a build the line said has no way back.
   */
  updateNow(version: string, options?: { anyway?: boolean }): Promise<void>;
  /**
   * The changelog published with `version`'s release, unchecked; undefined
   * when the release has none. Rejects when it cannot be fetched.
   */
  getReleaseChangelog(version: string): Promise<unknown>;
}

export function updateApi(ipc: RendererIpc): UpdateApi {
  return {
    getUpdateState: () =>
      ipc.invoke(GET_UPDATE_STATE_CHANNEL) as Promise<UpdateState | undefined>,
    onUpdateState: (listener) => listen(ipc, UPDATE_STATE_CHANNEL, listener),
    checkForUpdates: () =>
      ipc.invoke(UPDATE_ACTION_CHANNEL, 'check') as Promise<void>,
    reportStart: (step) => ipc.send(WINDOW_START_CHANNEL, step),
    updateNow: (version, options) =>
      ipc.invoke(
        UPDATE_ACTION_CHANNEL,
        options?.anyway ? 'update-anyway' : 'update',
        version,
      ) as Promise<void>,
    getReleaseChangelog: (version) =>
      ipc.invoke(RELEASE_CHANGELOG_CHANNEL, version),
  };
}
