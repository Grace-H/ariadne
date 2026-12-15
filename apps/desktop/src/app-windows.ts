import {
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
  type WebFrameMain,
} from 'electron';
import { join } from 'node:path';
import { APP_URL } from './app-origin.ts';
import { frameMayOpen } from './diagram-frames.ts';
import { allowEmbeddedViews } from './embedded-views.ts';
import { openPdfLinks } from './files/pdf-links.ts';
import { mailNavigation } from './mail/frame.ts';
import { requestFlush } from './flush-request.ts';
import { reloadAfterSave } from './reload-saved.ts';
import { FLUSH_CHANNEL, FLUSHED_CHANNEL } from './host-channels.ts';
import { WINDOW_START_CHANNEL } from './update-channels.ts';
import {
  NOT_STARTED,
  watchFirstWindow,
  type FirstWindowState,
} from './first-window.ts';
import { titleBarOverlay, windowBackground } from './theme.ts';
import { DEFAULT_THEME, type ThemeInput } from './theme-palette.ts';
import { isVideoSiteUrl, isWebUrl } from './web-links.ts';
import type { WindowState } from './window-state/store.ts';
import { WindowStateKeeper } from './window-state/keeper.ts';

/** Whether the system draws the window buttons over the page (not macOS). */
const DRAWS_WINDOW_BUTTONS = process.platform !== 'darwin';

/**
 * The app's main windows: creating them, telling them things, and letting
 * them save pending edits before they close or the app quits. Only their main
 * frames may use the app's IPC.
 */
export class AppWindows {
  readonly #windows = new Set<BrowserWindow>();
  /** Windows that have saved their pending edits, or whose user chose to discard them. */
  readonly #closable = new WeakSet<BrowserWindow>();
  /** Windows saving before they hide; showing one again calls the hide off. */
  readonly #hiding = new WeakSet<BrowserWindow>();
  #firstCreated = false;
  #first: Readonly<FirstWindowState> = NOT_STARTED;
  #onFirstChange: () => void = () => undefined;
  readonly #onCreate: ((window: BrowserWindow) => void)[] = [];
  readonly #onAllClosed: (last: BrowserWindow) => void;
  readonly #state: WindowStateKeeper;
  readonly #openWebLink: (window: BrowserWindow, url: string) => void;
  readonly #hideOnClose: (window: BrowserWindow) => boolean;
  readonly #onHiddenOnClose: (window: BrowserWindow) => void;
  /** The chosen accent and contrast, for the native backgrounds. */
  #theme: ThemeInput = DEFAULT_THEME;

  /**
   * `stateFile` keeps how the window was left, for the next start;
   * `openWebLink` opens a web link clicked in a window's mail or PDFs
   * where Settings › Browser says. `hideOnClose` says whether closing a
   * window hides it in the tray instead (background/), and
   * `onHiddenOnClose` hears when it did.
   */
  constructor(options: {
    onAllClosed: (last: BrowserWindow) => void;
    stateFile: string;
    openWebLink: (window: BrowserWindow, url: string) => void;
    hideOnClose?: (window: BrowserWindow) => boolean;
    onHiddenOnClose?: (window: BrowserWindow) => void;
  }) {
    this.#onAllClosed = options.onAllClosed;
    this.#state = new WindowStateKeeper(options.stateFile);
    this.#openWebLink = options.openWebLink;
    this.#hideOnClose = options.hideOnClose ?? (() => false);
    this.#onHiddenOnClose = options.onHiddenOnClose ?? (() => undefined);
  }

  get count(): number {
    return this.#windows.size;
  }

  get firstWindow(): Readonly<FirstWindowState> {
    return this.#first;
  }

  /** Called whenever the first window loads or fails; replaces any earlier listener. */
  setFirstWindowListener(listener: () => void): void {
    this.#onFirstChange = listener;
  }

  /** Calls `listener` with every window made from now on. */
  onCreate(listener: (window: BrowserWindow) => void): void {
    this.#onCreate.push(listener);
  }

  /** Whether `contents` is the page of one of these windows. */
  isOwnContents(contents: WebContents): boolean {
    for (const window of this.#windows)
      if (!window.isDestroyed() && window.webContents === contents) return true;
    return false;
  }

  /** Whether `frame` is the main frame of one of these windows. */
  isOwnFrame(frame: WebFrameMain | null): boolean {
    if (!frame) return false;
    for (const window of this.#windows) {
      if (!window.isDestroyed() && window.webContents.mainFrame === frame) {
        return true;
      }
    }
    return false;
  }

  /** An `ipcMain.handle` that only these windows may call. */
  handle(
    channel: string,
    listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
  ): void {
    ipcMain.handle(channel, (event, ...args: unknown[]) => {
      if (!this.isOwnFrame(event.senderFrame)) throw new Error('Not allowed');
      return listener(event, ...args);
    });
  }

  /** The pages of every open window, except `except`. */
  contents(except?: WebContents): WebContents[] {
    return [...this.#windows]
      .filter((window) => !window.isDestroyed())
      .map((window) => window.webContents)
      .filter((contents) => contents !== except);
  }

  /** The focused window, else the first one open; undefined when none is. */
  focusedOrFirst(): BrowserWindow | undefined {
    return (
      this.focused() ??
      [...this.#windows].find((window) => !window.isDestroyed())
    );
  }

  /** The app window that has focus, if one has. */
  focused(): BrowserWindow | undefined {
    const focused = BrowserWindow.getFocusedWindow();
    return focused && !focused.isDestroyed() && this.#windows.has(focused)
      ? focused
      : undefined;
  }

  /** Sends a message to every open window. */
  send(channel: string, payload: unknown): void {
    for (const contents of this.contents()) contents.send(channel, payload);
  }

  /**
   * Repaints every window's native background, and the window buttons over
   * its title bar, after a theme change; `theme` replaces the accent and
   * contrast they are worked out from.
   */
  syncBackgrounds(theme: ThemeInput = this.#theme): void {
    this.#theme = theme;
    const dark = nativeTheme.shouldUseDarkColors;
    const color = windowBackground('main', dark, theme);
    for (const window of this.#windows) {
      if (window.isDestroyed()) continue;
      window.setBackgroundColor(color);
      if (DRAWS_WINDOW_BUTTONS)
        window.setTitleBarOverlay(titleBarOverlay(dark, theme));
    }
  }

  /** The open windows that show, minimized ones included; not those in the tray. */
  visible(): BrowserWindow[] {
    return [...this.#windows].filter(
      (window) => !window.isDestroyed() && window.isVisible(),
    );
  }

  /**
   * Brings the first window to the front, showing it again from the tray;
   * false when there is none.
   */
  focus(): boolean {
    const [window] = this.#windows;
    if (!window) return false;
    this.#hiding.delete(window);
    if (window.isMinimized()) window.restore();
    if (!window.isVisible()) window.show();
    window.focus();
    return true;
  }

  /**
   * Shows every window hidden in the tray, the first in front; false when
   * none was hidden.
   */
  showHidden(): boolean {
    const hidden = [...this.#windows].filter(
      (window) => !window.isDestroyed() && !window.isVisible(),
    );
    for (const window of this.#windows) this.#hiding.delete(window);
    for (const window of hidden.reverse()) {
      window.show();
      window.focus();
    }
    return hidden.length > 0;
  }

  /** Saves a window's edits, then hides it in the tray (it stays open). */
  async hide(window: BrowserWindow): Promise<void> {
    this.#hiding.add(window);
    // Hidden either way: the page keeps edits that did not save, and closing
    // it for real later saves again first.
    await this.#flush(window);
    // Shown again meanwhile (the tray, a second launch), or quitting.
    if (!this.#hiding.has(window)) return;
    this.#hiding.delete(window);
    if (window.isDestroyed() || this.#closable.has(window)) return;
    window.hide();
  }

  /**
   * Saves a window's edits and closes it; resolves to false, leaving it
   * open, when they could not be saved, or with `onlyHidden` when it
   * showed again meanwhile.
   */
  async closeSaved(
    window: BrowserWindow,
    { onlyHidden = false } = {},
  ): Promise<boolean> {
    if (window.isDestroyed()) return true;
    if (!(await this.#flush(window))) return false;
    if (window.isDestroyed()) return true;
    if (onlyHidden && window.isVisible()) return false;
    this.#closable.add(window);
    window.close();
    return true;
  }

  /**
   * Saves every window's pending edits, asking whether to go on when some
   * could not be saved. Resolves to true when the windows may close.
   */
  async saveAll(): Promise<boolean> {
    // First, while the windows are surely still open: an update's installer
    // may stop the app before they close.
    this.#state.saveNow();
    if (!(await this.flushAll()) && !(await confirmDiscard('quit')))
      return false;
    this.allowClose();
    return true;
  }

  /**
   * Reloads a window's page (the View menu's two reload items) after the
   * same save as closing it: edits typed in the last moments would be lost
   * otherwise. When they can't be saved, the user may keep the window as is.
   */
  readonly #reloading = new Set<object>();

  async reloadSaved(
    window: BrowserWindow,
    { ignoreCache = false } = {},
  ): Promise<void> {
    if (window.isDestroyed()) return;
    await reloadAfterSave(this.#reloading, window, {
      flush: () => this.#flush(window),
      confirm: () => confirmDiscard('reload', window),
      reload: () => {
        if (window.isDestroyed()) return;
        if (ignoreCache) window.webContents.reloadIgnoringCache();
        else window.webContents.reload();
      },
    });
  }

  /** Asks every window to save pending edits; resolves to whether all did. */
  async flushAll(): Promise<boolean> {
    const saved = await Promise.all(
      [...this.#windows].map((w) => this.#flush(w)),
    );
    return saved.every(Boolean);
  }

  /** Lets every window close without saving first. */
  allowClose(): void {
    for (const window of this.#windows) this.#closable.add(window);
  }

  /**
   * Opens another window beside the focused one (New window, Ctrl+Shift+N),
   * on page `pageId` when given.
   */
  createBeside({ pageId }: { pageId?: string } = {}): BrowserWindow {
    const from = this.focusedOrFirst();
    return this.create(
      from ? this.#state.placeBeside(from) : undefined,
      pageId === undefined ? {} : { pageId },
    );
  }

  /**
   * Opens a window at `place`, else where the last one was left. A `hidden`
   * one loads without showing, in the tray (`background/`): it is placed,
   * maximized and remembered once it first shows. With `pageId` it opens
   * that page instead of the one used last.
   */
  create(
    place: WindowState = this.#state.place(),
    { hidden = false, pageId }: { hidden?: boolean; pageId?: string } = {},
  ): BrowserWindow {
    const dark = nativeTheme.shouldUseDarkColors;
    const window = new BrowserWindow({
      ...place.bounds,
      // Shown below, once maximized or full screen as it was left.
      show: false,
      title: 'Ariadne',
      // The packaged Windows app gets the same icon from its .exe; this one
      // also covers `pnpm dev` and Linux. Windows picks a size from the .ico.
      icon: join(
        import.meta.dirname,
        process.platform === 'win32' ? 'icon.ico' : 'icon.png',
      ),
      // Painted before the stylesheet loads: no white flash in the dark theme.
      backgroundColor: windowBackground('main', dark, this.#theme),
      // The slim title bar (#921): the page draws it, with the system's own
      // window buttons over its right end on Windows and Linux (Snap layouts
      // included) and the traffic lights at its left on macOS.
      titleBarStyle: 'hidden',
      ...(DRAWS_WINDOW_BUTTONS
        ? { titleBarOverlay: titleBarOverlay(dark, this.#theme) }
        : { trafficLightPosition: { x: 14, y: 11 } }),
      webPreferences: {
        preload: join(import.meta.dirname, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        // Only for artifacts and web embeds: allowEmbeddedViews refuses others.
        webviewTag: true,
      },
    });
    // Again once created: with mixed scaling, Windows can size a window
    // the constructor puts on another monitor by the primary one's scale.
    window.setBounds(place.bounds);
    // The app menu stays set, so its keys work, but never shows as a bar:
    // the title bar's menu button draws it.
    window.setMenuBarVisibility(false);
    const arrange = () => {
      this.#state.track(window, place.bounds);
      // Maximized first, so leaving full screen goes back to maximized.
      if (place.maximized) window.maximize();
      if (place.fullScreen) window.setFullScreen(true);
    };
    if (hidden) {
      // Maximizing would show it, and tracking a window never seen would
      // save its unmaximized size over the one the user left.
      window.once('show', arrange);
    } else {
      arrange();
      window.show();
    }
    this.#windows.add(window);
    if (!this.#firstCreated) {
      this.#firstCreated = true;
      this.#first = this.#watchFirst(window.webContents);
    }
    window.on('closed', () => {
      this.#windows.delete(window);
      if (this.#windows.size === 0) this.#onAllClosed(window);
    });
    // New windows never open inside the app shell. "Watch on YouTube" and
    // similar links from a player open in the default browser; nothing else
    // may open there. Not in a tab: a player could call window.open without
    // a click, and a tab would take the user away from what they were doing.
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (isVideoSiteUrl(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    openPdfLinks(window.webContents, (url) => this.#openWebLink(window, url));
    for (const listener of this.#onCreate) listener(window);
    // Artifacts and web embeds run in views of their own, locked down as
    // they attach.
    allowEmbeddedViews(window.webContents);
    // Frames hold none of the app's own files but the diagram frame. A
    // message's frame only ever shows messages: its web links open like any
    // other, and mail links in the mail app.
    window.webContents.on('will-frame-navigate', (event) => {
      if (event.isMainFrame) return;
      if (!frameMayOpen(event.url)) {
        event.preventDefault();
        return;
      }
      let from: string | undefined;
      try {
        from = event.frame?.url;
      } catch {
        // The frame is gone: there is nothing left in it to keep.
        return;
      }
      const mail = mailNavigation(from, event.url);
      if (mail.kind === 'allow') return;
      event.preventDefault();
      if (mail.kind !== 'open') return;
      if (isWebUrl(mail.url)) this.#openWebLink(window, mail.url);
      else void shell.openExternal(mail.url);
    });
    // Give the page a moment to save pending edits before it closes.
    window.on('close', (event) => {
      if (this.#closable.has(window) || window.webContents.isCrashed()) return;
      event.preventDefault();
      if (this.#hideOnClose(window)) {
        void this.hide(window).then(() => {
          if (!window.isDestroyed() && !window.isVisible())
            this.#onHiddenOnClose(window);
        });
        return;
      }
      void this.#flush(window).then(async (saved) => {
        if (saved || (await confirmDiscard('close', window))) {
          this.#closable.add(window);
          window.close();
        }
      });
    });
    void window.loadURL(pageId ? `${APP_URL}#page=${pageId}` : APP_URL);
    return window;
  }

  #watchFirst(contents: WebContents): Readonly<FirstWindowState> {
    return watchFirstWindow({
      contents,
      reports: {
        on: (listener: (event: IpcMainEvent, report: unknown) => void) =>
          ipcMain.on(WINDOW_START_CHANNEL, listener),
        off: (listener) => ipcMain.off(WINDOW_START_CHANNEL, listener),
      },
      isFirst: (event) =>
        event.sender === contents && event.senderFrame === contents.mainFrame,
      changed: () => this.#onFirstChange(),
    });
  }

  /**
   * Asks a window to save pending edits. Resolves to true once it has, and to
   * false when it reports a failure or does not answer within 3 s.
   */
  #flush(window: BrowserWindow): Promise<boolean> {
    if (this.#closable.has(window) || window.isDestroyed()) {
      return Promise.resolve(true);
    }
    return requestFlush({
      send: (requestId) => window.webContents.send(FLUSH_CHANNEL, requestId),
      listen: (onReply) => {
        const handler = (
          event: IpcMainEvent,
          requestId: unknown,
          saved: unknown,
        ) => onReply(event.sender, requestId, saved);
        ipcMain.on(FLUSHED_CHANNEL, handler);
        return () => ipcMain.off(FLUSHED_CHANNEL, handler);
      },
      isWindow: (sender) =>
        !window.isDestroyed() && sender === window.webContents,
    });
  }
}

/** Asks whether to go on anyway when some edits could not be saved. */
async function confirmDiscard(
  action: 'close' | 'quit' | 'reload',
  window?: BrowserWindow,
): Promise<boolean> {
  const options = {
    type: 'warning' as const,
    buttons: [
      action === 'reload' ? 'Keep working' : 'Keep open',
      action === 'close'
        ? 'Close anyway'
        : action === 'quit'
          ? 'Quit anyway'
          : 'Reload anyway',
    ],
    defaultId: 0,
    cancelId: 0,
    message: 'Some changes could not be saved',
    detail: `Recent edits have not reached Ariadne's background service yet. If you ${action} now, they will be lost.`,
  };
  const { response } =
    window && !window.isDestroyed()
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options);
  return response === 1;
}
