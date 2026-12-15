import { APP_SCHEME, APP_URL } from './app-origin.ts';

/*
 * A window may hold frames of the app's own files only for drawing
 * diagrams (renderer/diagrams/diagram-frame.html): its policy lets frames
 * load from `'self'`, which is everything the app scheme serves, and no
 * frame has a reason to open a file from the computer.
 */

/** Whether a frame in the window may go to `url`. */
export function frameMayOpen(url: string): boolean {
  if (url.startsWith('file:')) return false;
  if (!url.startsWith(`${APP_SCHEME}:`)) return true;
  return url === `${APP_URL}diagram-frame.html`;
}
