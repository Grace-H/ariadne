import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { AppWindows } from '../app-windows.ts';
import { OTHER_TABS_CHANNEL, SHOW_OTHER_TAB_CHANNEL } from './channels.ts';
import { handleTabSearch, MAX_OTHER_TABS } from './tab-search.ts';
import type { WindowTabs } from './window-tabs.ts';

type Handler = (event: { sender: object }, ...args: unknown[]) => unknown;

function fakeWindow(
  id: number,
  urls: string[],
  options = { destroyed: false },
) {
  const send = vi.fn();
  const window = {
    id,
    webContents: { send },
    isDestroyed: () => options.destroyed,
    isMinimized: () => true,
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
  };
  const tabs = {
    state: () => ({
      version: 1,
      activeId: undefined,
      tabs: urls.map((url, i) => ({
        id: `tab-${i + 1}`,
        url,
        title: `T${i + 1}`,
        audible: false,
        muted: false,
      })),
    }),
    showTab: vi.fn(),
  };
  return { window, tabs, send };
}

function setUp(...made: ReturnType<typeof fakeWindow>[]) {
  const handlers = new Map<string, Handler>();
  const windows = {
    handle: (channel: string, handler: Handler) =>
      handlers.set(channel, handler),
  } as unknown as AppWindows;
  const map = new Map(
    made.map((m) => [
      m.window as unknown as BrowserWindow,
      m.tabs as unknown as WindowTabs,
    ]),
  );
  handleTabSearch(windows, map);
  return {
    others: (sender: object) => handlers.get(OTHER_TABS_CHANNEL)!({ sender }),
    show: (sender: object, windowId: number, id: string) =>
      handlers.get(SHOW_OTHER_TAB_CHANNEL)!({ sender }, windowId, id),
  };
}

describe('tab search across windows', () => {
  it('lists other windows’ tabs with a page, not the asking window’s or a destroyed one’s', () => {
    const asking = fakeWindow(1, ['https://a.example/']);
    const other = fakeWindow(2, ['https://b.example/', '']);
    const gone = fakeWindow(3, ['https://c.example/'], { destroyed: true });
    const t = setUp(asking, other, gone);
    expect(t.others(asking.window.webContents)).toEqual([
      {
        windowId: 2,
        id: 'tab-1',
        url: 'https://b.example/',
        title: 'T1',
        audible: false,
        muted: false,
      },
    ]);
  });

  it('caps the list', () => {
    const asking = fakeWindow(1, []);
    const many = fakeWindow(
      2,
      Array.from(
        { length: MAX_OTHER_TABS + 50 },
        (_, i) => `https://s${i}.example/`,
      ),
    );
    const t = setUp(asking, many);
    expect(t.others(asking.window.webContents)).toHaveLength(MAX_OTHER_TABS);
  });

  it('shows a tab in its own window: restores, focuses and selects it', () => {
    const asking = fakeWindow(1, ['https://a.example/']);
    const other = fakeWindow(2, ['https://b.example/']);
    const t = setUp(asking, other);
    expect(t.show(asking.window.webContents, 2, 'tab-1')).toBe(true);
    expect(other.tabs.showTab).toHaveBeenCalledWith('tab-1');
    expect(other.window.restore).toHaveBeenCalled();
    expect(other.window.focus).toHaveBeenCalled();
    expect(other.send).toHaveBeenCalled();
    expect(asking.tabs.showTab).not.toHaveBeenCalled();
  });

  it('says false for a closed tab, a closed window or the asking window', () => {
    const asking = fakeWindow(1, ['https://a.example/']);
    const other = fakeWindow(2, ['https://b.example/']);
    const t = setUp(asking, other);
    expect(t.show(asking.window.webContents, 2, 'tab-9')).toBe(false);
    expect(t.show(asking.window.webContents, 5, 'tab-1')).toBe(false);
    expect(t.show(asking.window.webContents, 1, 'tab-1')).toBe(false);
    expect(other.tabs.showTab).not.toHaveBeenCalled();
  });
});
