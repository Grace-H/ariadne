import type { WindowStart } from '../update-channels.ts';

/**
 * Tells main how this window's start goes, for an update's trial: the new
 * build is kept only once its window made its views and read the workspace
 * (#1465). `renderer.ts` imports this first, so it hears an error from any
 * module after it.
 */

let shellMade = false;
let workspaceRead = false;

function report(step: WindowStart): void {
  try {
    window.ariadne.reportStart(step);
  } catch {
    // No bridge: the preload failed, and main sees no report at all.
  }
}

function onError(event: ErrorEvent): void {
  if (shellMade) return;
  const message =
    event.message ||
    (event.error instanceof Error ? event.error.message : 'unknown error');
  report({ step: 'error', message });
}

window.addEventListener('error', onError);

/** The window's views are made: call once its code ran to the end. */
export function reportShell(): void {
  if (shellMade) return;
  shellMade = true;
  window.removeEventListener('error', onError);
  report({ step: 'shell' });
}

/** The window read the workspace's projects and pages, the first time. */
export function reportWorkspace(): void {
  if (workspaceRead || !shellMade) return;
  workspaceRead = true;
  report({ step: 'workspace' });
}
