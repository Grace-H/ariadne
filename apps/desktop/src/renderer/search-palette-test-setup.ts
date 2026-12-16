import { vi } from 'vitest';
import type { Editor } from '@ariadne/editor';
import { createCommandRegistry } from './commands/registry.ts';
import { createSearchPalette } from './search-palette.ts';
import type { OtherTab } from '../browser-tabs/channels.ts';
import type { Shell } from './shell.ts';
import {
  daySpan,
  type HostSearchKind,
  type RecentItem,
  type RecentTarget,
  type RpcParams,
  type SearchRunResult,
  type SharedFolderState,
} from '@ariadne/contracts';
import { searchedKinds, searchText } from '@ariadne/database';
import type {
  BrowserState,
  BrowserTab,
} from '../browser-tabs/browser-state.ts';

/** The method each kind is searched by on its own, as tests name them. */
const SOURCE_METHODS: Record<HostSearchKind, string> = {
  page: 'pages.search',
  task: 'tasks.search',
  chat: 'conversations.search',
  run: 'runs.search',
  mail: 'mail.search',
  event: 'calendars.search',
  web: 'browserHistory.suggest',
};

/**
 * A stand-in for the host's `search.run`: each kind searched is asked of
 * `sources` by its own method's name with the params that method takes,
 * and a source answering an `Error` fails.
 */
function hostSearch(
  { query, kinds = {} }: RpcParams<'search.run'>,
  sources: (method: string, asked: Record<string, unknown>) => unknown,
): SearchRunResult {
  const result: SearchRunResult = { failed: [] };
  const { words, phrases, excluded, titleOnly } = query;
  const text = searchText({ words, phrases, excluded, titleOnly });
  const span = daySpan({ after: query.after?.day, before: query.before?.day });
  for (const [kind, limit] of searchedKinds(query, kinds)) {
    const project = query.project ? { projectId: query.project.id } : {};
    const found = sources(SOURCE_METHODS[kind], {
      query: text,
      limit,
      ...project,
      ...span,
    });
    if (found instanceof Error)
      result.failed.push({ kind, message: found.message });
    else {
      const hits = (found ?? []) as never[];
      Object.assign(result, { [kind]: { hits, total: hits.length } });
    }
  }
  return result;
}

/** An open tab: only what search reads. */
export const openTab = (id: string, change: Partial<BrowserTab>) =>
  ({
    id,
    url: '',
    title: '',
    audible: false,
    muted: false,
    ...change,
  }) as BrowserTab;

interface StartState {
  opened: RecentItem[];
  openNow: RecentTarget | undefined;
  assistantOpen: boolean;
}

export function setUp(start: Partial<StartState> = {}) {
  document.body.innerHTML = `
    <button id="search">Search</button>
    <button id="project-search">Search project</button>
    <div id="palette" hidden><div>
      <input id="palette-input" /><ul id="palette-results"></ul>
    </div></div>`;
  const answers: Record<string, unknown> = {
    'search.attachments': [],
    'pages.search': [{ id: 'p1', title: 'New task ideas', snippet: '' }],
    'tasks.search': [],
    'search.meaning': { state: 'ready', hits: [] },
    'browserHistory.suggest': [],
    'mail.search': [],
    'calendars.search': [],
    'conversations.search': [],
    'runs.search': [],
    'projectFiles.searchText': { hits: [], truncated: false, folders: [] },
  };
  const sources = vi.fn<
    (method: string, asked: Record<string, unknown>) => unknown
  >((method) => answers[method]);
  const call = vi.fn(async (method: string, params?: unknown) =>
    method === 'search.run'
      ? hostSearch(params as RpcParams<'search.run'>, sources)
      : answers[method],
  );
  const commands = createCommandRegistry(() => {});
  const newTask = vi.fn();
  commands.add({ id: 'tasks.new', title: 'New task', run: newTask });
  commands.add({
    id: 'assistant.toggle',
    title: 'Ask the assistant',
    run: () => undefined,
  });
  const getOtherTabs = vi.fn(async (): Promise<OtherTab[]> => []);
  const showOtherTab = vi.fn(async () => true);
  const browserAction = vi.fn(async () => undefined);
  const browser: { state: BrowserState; push(state: BrowserState): void } = {
    state: { version: 1, tabs: [], activeId: undefined },
    push: () => undefined,
  };
  const openFile = vi.fn(async () => undefined);
  const openProjectFile = vi.fn(async () => undefined);
  const showView = vi.fn();
  const openEvent = vi.fn();
  const openExternal = vi.fn(async () => undefined);
  let changed: () => void = () => undefined;

  const showTasks = vi.fn();
  const shell = {
    showTasks,
    api: {
      call,
      browserAction,
      openFile,
      getOtherTabs,
      showOtherTab,
      openProjectFile,
      openExternal,
      onHostEvent: (listener: (event: { event: string }) => void) => {
        changed = () => listener({ event: 'calendars.changed' });
      },
      onHostState: () => () => undefined,
      getBrowserState: async () => browser.state,
      onBrowserState: (listener: (state: BrowserState) => void) => {
        browser.push = listener;
        return () => undefined;
      },
    },
    projects: [
      { id: 'game', name: 'Ember Run', folders: [{ path: '/work/ember' }] },
      { id: 'empty', name: 'Notes', folders: [] },
    ],
    archivedProjects: [],
    selectedProject: 'game',
    showView,
    commands,
    connected: true,
    pages: [],
    pagesById: new Map(),
    taskList: [],
    // A page is open, so the assistant is offered for it.
    current: { id: 'p-now' },
    pendingRenames: new Map(),
    saveAll: async () => true,
    showError: vi.fn(),
  } as unknown as Shell;
  const button = document.querySelector<HTMLButtonElement>('#search')!;
  const openMail = vi.fn();
  const openConversation = vi.fn();
  const openRun = vi.fn();
  const state: StartState = {
    opened: [],
    openNow: undefined,
    assistantOpen: false,
    ...start,
  };
  const sharedFolders = new Map<string, SharedFolderState>([
    ['empty', { projectId: 'empty', state: 'none' }],
  ]);
  let description: Editor | undefined;
  const palette = createSearchPalette(shell, [button], {
    descriptionEditor: () => description,
    openMail,
    openEvent,
    openConversation,
    openRun,
    sharedFolder: (id) => sharedFolders.get(id),
    projectSearch:
      document.querySelector<HTMLButtonElement>('#project-search')!,
    shortcuts: () => ({
      recent: () => state.opened,
      current: () => state.openNow,
    }),
  });
  document.body.classList.toggle('ai-open', state.assistantOpen);
  const input = document.querySelector<HTMLInputElement>('#palette-input')!;
  const type = async (text: string) => {
    button.click();
    input.value = text;
    input.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(100);
  };
  const rows = () =>
    [...document.querySelectorAll('#palette-results [role=option]')].map(
      (row) => row.textContent,
    );
  const enter = () =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  return {
    palette,
    setEditors(page: Editor, task: Editor) {
      shell.current!.editor = page;
      description = task;
    },
    sharedFolders,
    openExternal,
    changed,
    call,
    /** What each kind's search was asked, by its own method's name and params. */
    sources,
    newTask,
    type,
    rows,
    enter,
    answers,
    browserAction,
    getOtherTabs,
    showOtherTab,
    showView,
    showTasks,
    openMail,
    openEvent,
    openConversation,
    openRun,
    openFile,
    openProjectFile,
    shell,
    state,
    browser,
  };
}

export const input = () =>
  document.querySelector<HTMLInputElement>('#palette-input')!;

export const chips = () =>
  [...document.querySelectorAll('.palette-filters button.filter-chip')].map(
    (chip) => chip.textContent,
  );
export const offers = () =>
  [...document.querySelectorAll('.palette-filters .palette-suggestion')].map(
    (offer) => offer.textContent,
  );
export const methods = (call: { mock: { calls: unknown[][] } }) =>
  call.mock.calls.map(([method]) => method);

export async function press(key: string, init: KeyboardEventInit = {}) {
  input().dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, ...init }),
  );
  await vi.advanceTimersByTimeAsync(100);
}
