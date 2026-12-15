import { protocol } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The window's own files are served from `ariadne-app://app/`, not loaded
 * from disk as `file://` URLs: Chromium keeps V8's compiled code for a
 * script only when the page has a real origin and the scheme asks for it
 * (`codeCache`, see `registerAppSchemes`), so from a file the 3 MB window
 * script was parsed and compiled again at every start, about a third of the
 * start's time (#1377).
 *
 * Only the files the window's pages load are served, never the main
 * process's own code or the host.
 */
export const APP_SCHEME = 'ariadne-app';
export const APP_URL = `${APP_SCHEME}://app/`;

/** The window's page, the frame that draws diagrams, their script and sheets. */
const FILES: Readonly<Record<string, string>> = {
  'index.html': 'text/html; charset=utf-8',
  'diagram-frame.html': 'text/html; charset=utf-8',
  'renderer.js': 'text/javascript; charset=utf-8',
  'styles.css': 'text/css; charset=utf-8',
  'theme.css': 'text/css; charset=utf-8',
  'fonts.css': 'text/css; charset=utf-8',
  'katex.css': 'text/css; charset=utf-8',
};

/** Fonts the sheets load, from the `fonts` folder. */
const FONT = /^fonts\/(?:katex\/)?[\w.-]+\.woff2$/;

/**
 * The file (relative to the app's folder) and type `url` asks for, or
 * nothing when it is not one the window may load.
 */
export function appFile(
  url: string,
): { file: string; type: string } | undefined {
  if (!URL.canParse(url)) return undefined;
  const { protocol: scheme, host, pathname, search } = new URL(url);
  if (scheme !== `${APP_SCHEME}:` || host !== 'app' || search !== '') {
    return undefined;
  }
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  const type = FILES[file] ?? (FONT.test(file) ? 'font/woff2' : undefined);
  return type === undefined ? undefined : { file, type };
}

/** Serves the window's files to its pages. Once the app is ready. */
export function serveApp(folder: string = import.meta.dirname): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const asked = request.method === 'GET' ? appFile(request.url) : undefined;
    if (!asked) return new Response('Not found', { status: 404 });
    try {
      return new Response(await readFile(join(folder, asked.file)), {
        headers: {
          'content-type': asked.type,
          'x-content-type-options': 'nosniff',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}
