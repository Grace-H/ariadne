import { BrowserWindow, clipboard, dialog, shell } from 'electron';
import { realpath, stat } from 'node:fs/promises';
import type { AppWindows } from './app-windows.ts';
import type { HostClient } from './host-client.ts';
import {
  COPY_TEXT_CHANNEL,
  MAX_COPY_CHARS,
  OPEN_EXTERNAL_CHANNEL,
  OPEN_FOLDER_CHANNEL,
  OPEN_PAGE_WINDOW_CHANNEL,
  PICK_FOLDERS_CHANNEL,
} from './desktop-channels.ts';
import { openLinkedFolder } from './open-folder.ts';
import { isWebUrl } from './web-links.ts';

/** What a page id looks like, so nothing else goes into a window's address. */
const PAGE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What windows may ask of the computer: open a web link, pick or open
 * folders, copy text.
 */
export function handleDesktopActions({
  windows,
  client,
}: {
  windows: AppWindows;
  client: HostClient;
}): void {
  windows.handle(OPEN_EXTERNAL_CHANNEL, async (_event, url) => {
    if (typeof url !== 'string' || !isWebUrl(url)) {
      throw new Error('Only web links can be opened');
    }
    await shell.openExternal(url);
  });
  windows.handle(COPY_TEXT_CHANNEL, async (_event, text) => {
    if (typeof text !== 'string' || text.length > MAX_COPY_CHARS)
      throw new Error('Only short text can be copied');
    await clipboard.writeText(text);
  });
  windows.handle(OPEN_PAGE_WINDOW_CHANNEL, (_event, id) => {
    if (typeof id !== 'string' || !PAGE_ID.test(id))
      throw new Error('Only a page can be opened in a window');
    windows.createBeside({ pageId: id });
  });
  windows.handle(PICK_FOLDERS_CHANNEL, async (event, purpose) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const options: Electron.OpenDialogOptions =
      purpose === 'run'
        ? {
            title: 'Find the run’s folder and link it to the project',
            buttonLabel: 'Use folder',
            properties: ['openDirectory'],
          }
        : purpose === 'shared'
          ? {
              title: 'Choose the project’s shared folder',
              buttonLabel: 'Share',
              properties: ['openDirectory', 'createDirectory'],
            }
          : purpose === 'find'
            ? {
                title: 'Find the folder that went missing',
                buttonLabel: 'Use folder',
                properties: ['openDirectory'],
              }
            : purpose === 'clone'
              ? {
                  title: 'Choose where to clone the repository',
                  buttonLabel: 'Choose',
                  properties: ['openDirectory', 'createDirectory'],
                }
              : {
                  title: 'Link folders to the project',
                  buttonLabel: 'Link',
                  properties: [
                    'openDirectory',
                    'multiSelections',
                    'createDirectory',
                  ],
                };
    const { canceled, filePaths } = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return canceled ? [] : filePaths;
  });
  windows.handle(OPEN_FOLDER_CHANNEL, async (_event, path) => {
    await openLinkedFolder(path, {
      listProjects: () => client.call('projects.list', undefined),
      sharedFolder: async (projectId) => {
        const shared = await client.call('projects.sharedFolder', {
          projectId,
          count: false,
        });
        return shared.state === 'none' ? null : shared.path;
      },
      isDirectory: async (folder) => (await stat(folder)).isDirectory(),
      realpath: (folder) => realpath(folder),
      openPath: (folder) => shell.openPath(folder),
      showItemInFolder: (folder) => shell.showItemInFolder(folder),
    });
  });
}
