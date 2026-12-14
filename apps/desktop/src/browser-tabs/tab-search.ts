import type { BrowserWindow } from 'electron';
import type { AppWindows } from '../app-windows.ts';
import {
  OTHER_TABS_CHANNEL,
  SHOW_OTHER_TAB_CHANNEL,
  SHOW_BROWSER_CHANNEL,
  type OtherTab,
} from './channels.ts';
import type { WindowTabs } from './window-tabs.ts';

/** Search and notification clicks both bring the tab's own window forward. */
export function revealTab(
  window: BrowserWindow,
  tabs: WindowTabs,
  id: string,
): void {
  if (window.isDestroyed()) return;
  tabs.showTab(id);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  window.webContents.send(SHOW_BROWSER_CHANNEL);
}

/** Most other-window tabs one search gets; the palette shows a handful. */
export const MAX_OTHER_TABS = 500;

export function handleTabSearch(
  windows: AppWindows,
  tabs: ReadonlyMap<BrowserWindow, WindowTabs>,
): void {
  windows.handle(OTHER_TABS_CHANNEL, ({ sender }) => {
    const others: OtherTab[] = [];
    for (const [window, own] of tabs) {
      if (window.isDestroyed() || window.webContents === sender) continue;
      for (const { id, url, title, audible, muted } of own.state().tabs) {
        if (url)
          others.push({ windowId: window.id, id, url, title, audible, muted });
        if (others.length >= MAX_OTHER_TABS) return others;
      }
    }
    return others;
  });

  // IDs start at tab-1 in each window. Either the window or the tab may
  // have closed while its result was on screen.
  windows.handle(SHOW_OTHER_TAB_CHANNEL, ({ sender }, windowId, id) => {
    for (const [window, own] of tabs) {
      if (
        window.isDestroyed() ||
        window.id !== windowId ||
        window.webContents === sender
      )
        continue;
      const tab = own.state().tabs.find((t) => t.id === id);
      if (!tab) return false;
      revealTab(window, own, tab.id);
      return true;
    }
    return false;
  });
}
