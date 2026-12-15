import type { BackgroundState } from '../../background/channels.ts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { latestAnswer } from '../latest-answer.ts';
import type {
  SettingsContext,
  SettingsSection,
} from '../settings/settings-section.ts';
import { isMac } from '../shell.ts';
import { segmented } from '../usage-view/segmented.ts';
import { nowLine } from './now-line.ts';
import {
  START_IN_TRAY_LABEL,
  START_UP_LABEL,
  startUpSetting,
} from './start-up-setting.ts';

type CloseChoice = 'tray' | 'quit';

const CLOSE_LABELS: Record<CloseChoice, string> = {
  tray: navigator.platform.startsWith('Win')
    ? 'Keep running in the tray'
    : 'Keep running in the background',
  quit: 'Quit Ariadne',
};

const CLOSE_LABEL = 'When I close the window';

function closeNote({
  platform,
  supported,
  closeToTray,
}: BackgroundState): string {
  if (!supported)
    return platform === 'linux'
      ? 'No system tray detected. Closing the last window quits Ariadne. Enable tray icons in your desktop and restart Ariadne to keep it running in the background.'
      : 'The background icon is unavailable. Closing the last window quits Ariadne.';
  if (!closeToTray)
    return 'Closing the last window quits Ariadne. Reminders and scheduled runs wait until it starts again.';
  const location = platform === 'darwin' ? 'menu bar' : 'notification area';
  return `Reminders, scheduled agent runs and mail keep going when you close the window. Choose Open Ariadne or Quit Ariadne from the icon in the ${location}.`;
}

/**
 * Settings › Background (epic #1012): what closing the window does, and the
 * Right now line with Quit. Main keeps the choice and does the rest
 * (`background/`). Also adds Quit Ariadne and Close to the tray to Ctrl+K,
 * and opens itself when the tray menu or the first-close notification asks.
 */
function mountBackground(
  root: HTMLElement,
  { api, commands, onError, open }: SettingsContext,
) {
  let state: BackgroundState | undefined;
  const states = latestAnswer();
  const nows = latestAnswer();

  const close = segmented<CloseChoice>(
    CLOSE_LABEL,
    ['tray', 'quit'],
    CLOSE_LABELS,
    (choice) => choose(choice),
  );
  const closeRow = el(
    'div',
    { id: 'close-to-tray', className: 'appearance-setting' },
    el('span', { className: 'appearance-label', textContent: CLOSE_LABEL }),
    close.group,
  );
  const note = el('p', { className: 'settings-intro' });
  const startUp = startUpSetting(api, {
    commands,
    onError,
    reload: () => load(),
    drop: () => states.drop(),
  });
  const line = el('p', { className: 'settings-status', textContent: ' ' });
  line.setAttribute('aria-live', 'polite');
  const quit = button('Quit Ariadne', () => api.quitApp());
  root.append(
    closeRow,
    note,
    startUp.part,
    el('h3', { className: 'settings-subhead', textContent: 'Right now' }),
    el(
      'div',
      { id: 'background-now', className: 'settings-field' },
      line,
      quit,
    ),
  );

  function draw(next: BackgroundState): void {
    state = next;
    closeRow.hidden = !next.supported;
    close.mark(next.closeToTray ? 'tray' : 'quit');
    note.textContent = closeNote(next);
    startUp.draw(next);
  }

  function choose(choice: CloseChoice): void {
    if (!state) return;
    const keepRunning = choice === 'tray';
    draw({ ...state, closeToTray: keepRunning });
    // The answer to an older load must not undo this choice.
    states.drop();
    api.setCloseToTray(keepRunning).catch((error: unknown) => {
      onError(error);
      load();
    });
  }

  function load(): void {
    const sent = states.ask();
    api.getBackground().then(
      (next) => {
        if (!sent.stale()) draw(next);
      },
      (error: unknown) => onError(error),
    );
  }

  function loadNow(): void {
    const sent = nows.ask();
    api.backgroundNow().then(
      (now) => {
        if (!sent.stale()) line.textContent = nowLine(now, new Date());
      },
      (error: unknown) => {
        if (!sent.stale()) line.textContent = errorText(error);
      },
    );
  }

  api.onBackground((next) => {
    states.drop();
    draw(next);
  });
  // Main opens Background, or Updates after a rollback (`about`).
  api.onOpenSettings((id) => open(id === 'about' ? 'about' : 'background'));
  commands.add(
    {
      id: 'app.quit',
      title: 'Quit Ariadne',
      keywords: ['exit', 'close', 'stop'],
      run: () => api.quitApp(),
    },
    {
      id: 'app.closeToTray',
      title: isMac() ? 'Close to the menu bar' : 'Close to the tray',
      keywords: ['hide', 'background', 'notification area', 'minimize'],
      enabled: () => state?.supported ?? false,
      run: () => api.closeToTray(),
    },
  );
  load();

  let shown = false;
  // Back from Windows' Startup apps: say what it holds now.
  window.addEventListener('focus', () => {
    if (shown) load();
  });

  return {
    show: () => {
      shown = true;
      load();
      loadNow();
    },
    hide: () => {
      shown = false;
      nows.drop();
    },
    setConnected: () => loadNow(),
  };
}

export const backgroundSection: SettingsSection = {
  id: 'background',
  label: 'Background',
  group: 'General',
  description:
    'Keep Ariadne running when its window is closed, so reminders and agent runs keep going.',
  keywords: [
    'tray',
    'notification area',
    'menu bar',
    'close',
    'quit',
    'exit',
    'minimize',
    'startup',
    'sign in',
  ],
  settings: [
    {
      label: CLOSE_LABEL,
      help: 'Keep running in the background, or quit Ariadne.',
      keywords: ['tray', 'notification area', 'close', 'background', 'quit'],
      anchor: 'close-to-tray',
    },
    {
      label: START_UP_LABEL,
      help: 'Start Ariadne when you sign in.',
      keywords: ['startup', 'sign in', 'login', 'boot', 'launch', 'windows'],
      anchor: 'start-with-windows',
    },
    {
      label: START_IN_TRAY_LABEL,
      help: 'Start at sign-in without opening a window.',
      keywords: ['startup', 'tray', 'hidden', 'minimized', 'background'],
      anchor: 'start-in-tray',
    },
    {
      label: 'Right now',
      help: 'Since when Ariadne runs, its agent runs at work and its memory, with Quit.',
      keywords: ['quit', 'exit', 'memory', 'running'],
      anchor: 'background-now',
    },
  ],
  mount: mountBackground,
};
