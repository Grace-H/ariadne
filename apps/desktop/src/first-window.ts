import type { WindowStart } from './update-channels.ts';

/**
 * How the first window's start went; an update's trial waits on it. A build
 * is only usable once its window made its views (`shell`) and read the
 * workspace (`workspace`), not merely loaded its page: a missing script or
 * an error at start leaves a loaded but empty window (#1465).
 */
export interface FirstWindowState {
  /** The page loaded, scripts or not. */
  loaded: boolean;
  /** The window's code ran and made its views. */
  shell: boolean;
  /** The window read the workspace's projects and pages. */
  workspace: boolean;
  /** Why the start failed, in words for the user. */
  failed: string | undefined;
}

/** Before the first window exists. */
export const NOT_STARTED: Readonly<FirstWindowState> = {
  loaded: false,
  shell: false,
  workspace: false,
  failed: undefined,
};

/** Electron's `did-fail-load` arguments. */
type DidFailLoad = [
  event: unknown,
  code: number,
  description: string,
  url: string,
  mainFrame: boolean,
];

/** The parts of a window's `WebContents` this watch uses. */
export interface WatchedContents {
  once(event: 'did-finish-load', listener: () => void): unknown;
  on(event: 'did-fail-load', listener: (...args: DidFailLoad) => void): unknown;
  on(
    event: 'render-process-gone',
    listener: (event: unknown, details: { reason: string }) => void,
  ): unknown;
  once(event: 'destroyed', listener: () => void): unknown;
}

/** Where the window's start reports arrive (`WINDOW_START_CHANNEL` on `ipcMain`). */
export interface StartReports<Event> {
  on(listener: (event: Event, report: unknown) => void): void;
  off(listener: (event: Event, report: unknown) => void): void;
}

/**
 * How long a loaded page gets to make its views: its script runs before
 * the page counts as loaded, so this only covers a busy main process.
 */
const SHELL_GRACE_MS = 30_000;
const MAX_ERROR = 300;

/**
 * Follows the first window's start: loaded, views made, workspace read, or
 * why it failed. `isFirst` tells the window's own reports from others'.
 * Calls `changed` on every step.
 */
export function watchFirstWindow<Event>({
  contents,
  reports,
  isFirst,
  changed,
  graceMs = SHELL_GRACE_MS,
}: {
  contents: WatchedContents;
  reports: StartReports<Event>;
  isFirst: (event: Event) => boolean;
  changed: () => void;
  graceMs?: number;
}): Readonly<FirstWindowState> {
  const first: FirstWindowState = {
    loaded: false,
    shell: false,
    workspace: false,
    failed: undefined,
  };
  /** The first error that got out before the views were made. */
  let error: string | undefined;
  let grace: ReturnType<typeof setTimeout> | undefined;
  function stop(): void {
    clearTimeout(grace);
    reports.off(onReport);
  }
  function fail(reason: string): void {
    if (first.failed || first.workspace) return;
    first.failed = reason;
    stop();
    changed();
  }
  function onReport(event: Event, report: unknown): void {
    if (!isFirst(event) || first.failed) return;
    const start = parseStart(report);
    if (!start) return;
    if (start.step === 'error') {
      // Fatal only if the views never come: said then.
      if (!first.shell) error ??= start.message;
      return;
    }
    if (start.step === 'shell') first.shell = true;
    else if (first.shell) first.workspace = true;
    else return;
    if (first.workspace) stop();
    changed();
  }
  reports.on(onReport);
  contents.once('did-finish-load', () => {
    first.loaded = true;
    if (!first.shell && !first.failed) {
      grace = setTimeout(() => {
        // The report can come after the page counts as loaded.
        if (first.shell) return;
        fail(
          error
            ? `its window failed to start (${error})`
            : 'its window loaded, but the app in it did not start',
        );
      }, graceMs);
    }
    changed();
  });
  contents.on(
    'did-fail-load',
    // eslint-disable-next-line max-params -- Electron's did-fail-load signature
    (_event, _code, description, _url, mainFrame) => {
      if (!mainFrame || first.loaded) return;
      fail(`its window did not load (${description})`);
    },
  );
  contents.on('render-process-gone', (_event, details) => {
    fail(`its window stopped (${details.reason})`);
  });
  contents.once('destroyed', stop);
  return first;
}

/**
 * Why a window that loaded is not usable yet, for a trial that ran out of
 * time; undefined once it read the workspace.
 */
export function firstWindowProblem(
  first: Readonly<FirstWindowState>,
): string | undefined {
  if (first.failed) return first.failed;
  if (!first.loaded) return 'its window did not load';
  if (!first.shell) return 'its window loaded, but the app in it did not start';
  if (!first.workspace) return 'its window could not read your workspace';
  return undefined;
}

/** A report from a window, unchecked until here. */
function parseStart(value: unknown): WindowStart | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { step, message } = value as Record<string, unknown>;
  if (step === 'shell' || step === 'workspace') return { step };
  if (step === 'error') {
    const text = typeof message === 'string' ? message : 'unknown error';
    return { step, message: text.slice(0, MAX_ERROR) };
  }
  return undefined;
}
