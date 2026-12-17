import {
  MAX_NARROWED_HITS,
  type Project,
  type SharedFolderState,
} from '@ariadne/contracts';
import type { BrowserState } from '../browser-tabs/browser-state.ts';
import {
  findTabs,
  MAX_TAB_HITS,
  watchOpenTabs,
  withTabHits,
} from './browser/tab-hits.ts';
import { activeTab } from './browser/tab-display.ts';
import { tabSoundCommands } from './browser/tab-sound.ts';
import {
  anyProject,
  inArchivedProject,
  outsideArchived,
} from './archived-projects.ts';
import type { Editor } from '@ariadne/editor';
import { addEquationCommands } from './equation-commands.ts';
import type { CalendarView } from './calendar-view/calendar-view.ts';
import { joinCall } from './calendars/event-details.ts';
import type { Command } from './commands/registry.ts';
import { currentView } from './current-view.ts';
import { didAction } from './tips/actions.ts';
import {
  searchAttachments,
  MAX_FILE_HITS,
  queueFileSearch,
  wantsFiles,
} from './palette-files.ts';
import {
  hostSpan,
  moreHostRows,
  searchEventHits,
  searchHost,
} from './palette-sources.ts';
import { recentHits, startOrder, suggestedHits } from './palette-start.ts';
import { withLocalTitle } from './page-tree/local-title.ts';
import {
  commandHits,
  commandQuery,
  MAX_HITS,
  type PaletteHit,
  recentPages,
  withCommandHits,
} from './palette-hits.ts';
import {
  createPalette,
  type PaletteOptions,
  type SearchAnswer,
} from './palette.ts';
import { tabCounts, tabOfKind } from './search-window/kinds.ts';
import { paletteActions } from './search-window/actions-part.ts';
import { secondAction } from './search-window/second-action.ts';
import { windowParts, withPageDates } from './search-window/window-parts.ts';
import {
  createFilterBar,
  type FilterBar,
  type FilteredQuery,
} from './search-filters/filter-bar.ts';
import {
  hasFilters,
  hasKindBound,
  leftOutLine,
  narrowedEmptyText,
} from './search-filters/filter-words.ts';
import type { SearchFilters } from '@ariadne/database';
import type { ShortcutsView } from './shortcuts.ts';
import { onSearchRequest } from './search-request.ts';
import { $, isMac, onCommandKey, type Shell } from './shell.ts';

export interface SearchPaletteOptions {
  descriptionEditor(): Editor | undefined;
  openEvent: CalendarView['openEvent'];
  /** Shows a message in Mail. */
  openMail(id: number): void;
  /** Shows a chat conversation in the Assistant, at a message when given. */
  openConversation(id: string, messageId?: number): void;
  /**
   * The sidebar's Recent and the item marked open, made after the palette:
   * asked for only once it opens.
   */
  shortcuts(): Pick<
    ShortcutsView,
    'recent' | 'current' | 'isStarred' | 'toggle'
  >;
  /** Shows an agent run in Agent runs. */
  openRun(id: string): void;
  /**
   * A project's shared folder as the window last heard of it, searched
   * like a linked folder; undefined while unknown.
   */
  sharedFolder(projectId: string): SharedFolderState | undefined;
  /** The sidebar head's Search, which opens kept to the chosen project. */
  projectSearch?: HTMLButtonElement;
}

/** The command that opens search narrowed to mail (`/` in Mail). */
export const SEARCH_MAIL = 'search.mail';

/**
 * Views where the item marked open is the one in front, by the kind of
 * item each shows; in any other, the page behind is still marked open.
 */
const SHOWS_ITEM = new Map([
  ['page', 'page'],
  ['tasks', 'task'],
  ['chat', 'conversation'],
  ['mail', 'mail'],
  ['runs', 'run'],
]);

/** The command that floats the browser's video, while the browser shows a page. */
function pictureInPicture(
  tabs: Parameters<typeof activeTab>[0],
  act: (action: { type: 'picture-in-picture'; id: string }) => void,
): Command[] {
  const tab = activeTab(tabs);
  if (currentView() !== 'browser' || !tab?.url || tab.error) return [];
  return [
    {
      id: `browser.picture-in-picture:${tab.id}`,
      title: 'Picture in picture',
      keywords: ['pip', 'video', 'floating'],
      run: () => act({ type: 'picture-in-picture', id: tab.id }),
    },
  ];
}

/**
 * The search palette (Ctrl K): pages by words and meaning, tasks, chat
 * conversations, agent runs, mail, calendar events, open tabs across windows, sites, lines
 * inside a project's linked files, and the window's commands (only those
 * after `>`). Chips under the box, or
 * `page:`, `#Project`, `after:` and `before:` typed in it, narrow the
 * search to one kind, one project or a span of days. Opens on everything
 * from the title bar's search box (`searchButtons`) and Ctrl K, and kept
 * to the chosen project from the sidebar head's Search and Ctrl Shift F.
 */
export function createSearchPalette(
  shell: Shell,
  searchButtons: readonly HTMLButtonElement[],
  options: SearchPaletteOptions,
): ReturnType<typeof createPalette> {
  const { api, commands } = shell;
  const mac = isMac();
  const searchFiles = queueFileSearch(({ projectId, query }) =>
    api.call('projectFiles.searchText', { projectId, query }),
  );
  const openTabs = watchOpenTabs(api);
  const act = (action: Parameters<typeof api.browserAction>[0]) =>
    void api.browserAction(action).catch(shell.showError);
  commands.addSource(() => tabSoundCommands(openTabs(), act));
  commands.addSource(() => pictureInPicture(openTabs(), act));
  const input = $<HTMLInputElement>('#palette-input');
  const filters = createFilterBar({
    input,
    projects: () => shell.projects,
    onChange: () => input.dispatchEvent(new Event('input')),
    edit: (name, chip) => parts.tools.edit(name, chip),
  });
  const parts = windowParts(shell, input, filters, {
    pickTab: (tab) => palette.pickTab(tab),
    actions: paletteActions(shell, options.shortcuts, () => palette),
  });
  /** The project whose files a query looks in: its own, or the chosen one. */
  const filesProject = ({ filters: { project } }: FilteredQuery) =>
    anyProject(shell, project?.id ?? shell.selectedProject);
  /**
   * Whether a project has files to search: linked folders, or a shared
   * folder (asked about while the window hasn't heard whether it has one).
   */
  const hasFiles = (project: Project | undefined, unknown: boolean) => {
    if (!project) return false;
    if (project.folders.length > 0) return true;
    const shared = options.sharedFolder(project.id);
    return shared ? shared.state === 'ready' : unknown;
  };
  const palette = createPalette({
    root: $('#palette'),
    input,
    list: $<HTMLUListElement>('#palette-results'),
    filters,
    tabs: parts.tabs,
    hints: parts.hints,
    tools: parts.tools,
    mac,
    ...searchSources(shell, openTabs, mac),
    second: (hit) => secondAction(shell, hit),
    related: (query) => relatedOf(api, query),
    files: (query) => {
      const { kind, after, before } = query.filters;
      // Lines have no date: a date filter leaves them out.
      if ((kind && kind !== 'file') || after || before) return undefined;
      if (textFilters(query.filters)) return undefined;
      if (!wantsFiles(query.words)) return undefined;
      const project = filesProject(query);
      const most = kind ? MAX_NARROWED_HITS : MAX_FILE_HITS;
      // Attached PDFs follow page scope. Only disk searches need a selected folder.
      const attached = searchAttachments(api.call, {
        query: query.words,
        most,
        projectId: query.filters.project?.id,
      });
      if (!project || !hasFiles(project, true)) return attached;
      const lines = searchFiles({
        projectId: project.id,
        query: query.words,
        most,
      });
      return Promise.all([attached, lines.catch(() => [])]).then(
        ([pdfs, files]) => [...pdfs, ...files].slice(0, most),
      );
    },
    emptyText: (query) =>
      narrowedEmptyText(query, {
        hasFolders: hasFiles(filesProject(query), false),
      }) ?? tabsEmptyText(query, mac),
    most: ({ filters }) => (hasFilters(filters) ? MAX_NARROWED_HITS : MAX_HITS),
    start: () => startHits(shell, options, mac),
    pageIcon: (id) => shell.pagesById.get(id)?.icon ?? '',
    events: (query) => searchEventHits(api, query),
    join: (event) => joinCall(api, event, shell.showError),
    open: (hit) => openHit(shell, options, hit, openTabs()),
    onError: shell.showError,
  });

  function openSearch(scope?: SearchFilters, words?: string): void {
    if (!shell.connected) return;
    // Send typed text first, so search sees the latest words.
    void shell.saveAll();
    narrowOpen(filters, input, scope);
    palette.show(scope, words);
  }
  // A sidebar section's See all opens the search it shows.
  onSearchRequest((filters, words) => openSearch(filters, words));

  api.onHostEvent(({ event }) => {
    if (event === 'calendars.changed') palette.refreshEvents();
  });
  // Nothing can be found while the host is away.
  api.onHostState((state) => {
    if (state.status !== 'connected') palette.hide();
  });
  for (const button of searchButtons) {
    button.addEventListener('click', () => openSearch());
  }
  onCommandKey('k', () => {
    didAction('key:search');
    openSearch();
  });
  addEquationCommands(commands, palette.origin, () => [
    shell.current?.editor,
    options.descriptionEditor(),
  ]);
  commands.add(
    searchMailCommand(shell, openSearch),
    searchProject(shell, options.projectSearch, openSearch),
  );
  return { ...palette, show: openSearch };
}

/**
 * What the window searches: commands alone after `>`, else the host's
 * kinds with open tabs among them and commands by their words; and the
 * next rows of the one kind a search keeps to.
 */
function searchSources(
  shell: Shell,
  openTabs: () => BrowserState | undefined,
  mac: boolean,
): Pick<PaletteOptions, 'search' | 'more'> {
  const { api, commands } = shell;
  return {
    search: async (query) => {
      const only = commandQuery(query.words);
      if (only !== undefined)
        return { hits: commandHits(only, commands.list(), mac), totals: {} };
      const found = await searchWithTabs(
        api,
        query,
        tabHits(api, openTabs(), query, shell.showError),
        shell.showError,
      );
      const hits = withPageDates(shell, found.hits);
      // Under rows of every kind: which kinds a status, sender or state left out.
      const left = query.filters.kind === undefined && hits.length > 0;
      const note = left ? leftOutLine(query.filters) : undefined;
      const answer = { ...found, ...(note ? { note } : {}) };
      if (hasFilters(query.filters)) return { ...answer, hits };
      return {
        ...answer,
        hits: withCommandHits(query.words, commands.list(), hits, mac),
      };
    },
    more: (query, found, totals) => {
      const total = tabCounts(totals)[tabOfKind(query.filters.kind)] ?? 0;
      // Only rows the host's offset counts: not open tabs, related rows or
      // lines inside files.
      const listed = found.filter(
        (hit) => !hit.related && hit.kind !== 'tab' && hit.kind !== 'file',
      ).length;
      const open = found.filter((hit) => hit.kind === 'tab').length;
      return moreHostRows(api, query, { listed, total: total - open })?.then(
        (hits) => withPageDates(shell, hits),
      );
    },
  };
}

/**
 * Keeps a search already open to `scope`, when one is asked for again (the
 * sidebar's Search while Ctrl+K is open); show alone only selects the box.
 */
function narrowOpen(
  bar: FilterBar,
  input: HTMLInputElement,
  scope: SearchFilters | undefined,
): void {
  if (!scope || $('#palette').hidden) return;
  bar.reset(scope);
  input.dispatchEvent(new Event('input'));
}

/** The chosen project as a search filter; none for All projects. */
function projectFilter(shell: Shell): SearchFilters | undefined {
  const project = anyProject(shell, shell.selectedProject);
  return project && { project: { id: project.id, name: project.name } };
}

/**
 * Search this project (Ctrl+Shift+F), which the sidebar head's Search
 * (`button`) runs too: the palette kept to the project the sidebar shows,
 * or on everything under All projects.
 */
function searchProject(
  shell: Shell,
  button: HTMLButtonElement | undefined,
  openSearch: (filters?: SearchFilters) => void,
): Command {
  const run = () => openSearch(projectFilter(shell));
  button?.addEventListener('click', run);
  return {
    id: 'search.project',
    title: 'Search this project',
    key: 'shift+f',
    keywords: ['find', 'scope', 'in project'],
    // Under All projects it searches everything, so the key is never dead.
    enabled: () => shell.connected,
    run,
  };
}

/** Search mail, which `/` in Mail runs: the palette with Mail chosen. */
function searchMailCommand(
  shell: Shell,
  openSearch: (filters: SearchFilters) => void,
): Command {
  return {
    id: SEARCH_MAIL,
    title: 'Search mail',
    letter: '/',
    keywords: ['find', 'message', 'inbox', 'email'],
    enabled: () => shell.connected,
    run: () => openSearch({ kind: 'mail' }),
  };
}

/**
 * What the palette lists before anything is typed: the items opened
 * lately (then pages edited lately), less the one in front and those of
 * archived projects, and the actions worth doing where the user is.
 */
function startHits(
  shell: Shell,
  options: SearchPaletteOptions,
  mac: boolean,
): PaletteHit[] {
  const view = currentView();
  const shortcuts = options.shortcuts();
  const marked = shortcuts.current();
  const now = SHOWS_ITEM.get(view) === marked?.kind ? marked : undefined;
  const front = (item: { kind: string; id: string }) =>
    item.kind === now?.kind && item.id === now.id;
  const recent = recentHits({
    opened: shortcuts.recent(),
    edited: recentPages(
      outsideArchived(shell.pages, shell.archivedProjects).map((p) =>
        withLocalTitle(shell, p),
      ),
    ),
    skip: (item) => front(item) || inArchivedProject(shell, item),
  });
  const suggested = suggestedHits(
    {
      view,
      hasPage: shell.current !== undefined,
      project: anyProject(shell, shell.selectedProject)?.name,
      // The assistant panel beside the page sets this while it shows.
      assistantOpen: document.body.classList.contains('ai-open'),
    },
    shell.commands.list(),
    mac,
  );
  return startOrder(recent, suggested);
}

/** Opens a bookmark or visited page in a new tab, in the profile it was visited in. */
function openSite(shell: Shell, hit: PaletteHit): void {
  if (!hit.url) return;
  const { url, profile } = hit;
  shell.api
    .browserAction({ type: 'open', text: url, ...(profile ? { profile } : {}) })
    .then(() => shell.showView('browser'))
    .catch(shell.showError);
}

/** Matches by meaning, for pages and tasks and words alone. */
function relatedOf(api: Shell['api'], { words, filters }: FilteredQuery) {
  const { kind, project, ...days } = filters;
  if (kind !== undefined && kind !== 'page' && kind !== 'task') return;
  if (textFilters(days)) return;
  return api.call('search.meaning', {
    query: words,
    ...(kind ? { kind, limit: MAX_NARROWED_HITS } : {}),
    ...(project ? { projectId: project.id } : {}),
    ...hostSpan(days),
  });
}

/**
 * Whether a phrase, a left-out word, `in:title`, or a status, priority,
 * sender, creation day or state narrows: sources that match words alone
 * (lines in files, open tabs, search by meaning) leave out.
 */
const textFilters = (filters: SearchFilters): boolean =>
  filters.phrases !== undefined ||
  filters.excluded !== undefined ||
  filters.titleOnly === true ||
  hasKindBound(filters);

/**
 * The open tabs `query` finds: up to a few among the other kinds, more when
 * narrowed to tabs, none when narrowed to another kind, a project or days.
 */
async function tabHits(
  api: Shell['api'],
  state: BrowserState | undefined,
  { words, filters }: FilteredQuery,
  onError: (error: unknown) => void,
): Promise<PaletteHit[]> {
  const { kind, project, after, before } = filters;
  // Tabs are matched by words alone, not by phrases or what to leave out.
  // Browser (`web`) lists them before the sites.
  if (
    (kind && kind !== 'tab' && kind !== 'web') ||
    project ||
    after ||
    before ||
    textFilters(filters)
  )
    return [];
  const others = await api.getOtherTabs().catch((error: unknown) => {
    onError(error);
    return [];
  });
  return findTabs(
    state,
    words,
    kind ? MAX_NARROWED_HITS : MAX_TAB_HITS,
    others,
  );
}

/** What a search narrowed to tabs says when a date or no open tab leaves none. */
function tabsEmptyText(
  { words, filters }: FilteredQuery,
  mac: boolean,
): string | undefined {
  if (filters.kind !== 'tab') return;
  if (filters.after || filters.before)
    return 'Open tabs have no date. Remove the date filter to find them.';
  if (words.trim()) return;
  return `No tabs are open in the Browser. Open one there with ${mac ? '⌘T' : 'Ctrl+T'}.`;
}

/**
 * Shows open tab `id` in the Browser, with the keyboard in its page. The
 * Browser shows first, so main knows where the page goes when it focuses it.
 */
function showTab(
  shell: Shell,
  id: string,
  tabs: BrowserState | undefined,
): void {
  // Rows stay as listed while search is open; the tab may have closed since.
  if (!tabs?.tabs.some((tab) => tab.id === id)) {
    shell.showError(new Error('That tab was closed.'));
    return;
  }
  shell.showView('browser');
  shell.api.browserAction({ type: 'show', id }).catch(shell.showError);
}

/** Opens what a row stands for, where it lives. */
function openHit(
  shell: Shell,
  options: SearchPaletteOptions,
  hit: PaletteHit,
  tabs: BrowserState | undefined,
): void {
  const { api, commands } = shell;
  const { openMail, openConversation, openRun } = options;
  switch (hit.kind) {
    case 'command':
      commands.run(hit.id);
      return;
    case 'task':
      shell.showTasks(hit.id);
      return;
    case 'site':
      openSite(shell, hit);
      return;
    case 'tab':
      if (hit.otherTab) {
        void api
          .showOtherTab(hit.otherTab.windowId, hit.otherTab.id)
          .then((shown) => {
            if (!shown) shell.showError(new Error('That tab was closed.'));
          })
          .catch(shell.showError);
      } else showTab(shell, hit.id, tabs);
      return;
    case 'file':
      if (hit.path)
        void api
          .openProjectFile({ path: hit.path, show: false })
          .catch(shell.showError);
      else
        void api
          .openFile({ id: hit.id, name: hit.title })
          .catch(shell.showError);
      return;
    case 'event':
      if (hit.event) options.openEvent(hit.event);
      return;
    case 'mail':
      openMail(Number(hit.id));
      return;
    case 'chat':
      openConversation(hit.id, hit.messageId);
      return;
    case 'run':
      openRun(hit.id);
      return;
    case 'page':
      shell.focusedId = hit.id;
      shell.showPages(hit.id);
      shell.run(
        shell
          .openPage(hit.id)
          .then(() => shell.current?.editor.commands.focus('end')),
      );
  }
}

/**
 * What the host finds, with open tabs across windows among it. Tabs need no
 * host: when every host search fails they still show, and the failure is
 * reported; it fails only when there are no tabs to show either.
 */
async function searchWithTabs(
  api: Shell['api'],
  query: FilteredQuery,
  tabs: Promise<PaletteHit[]>,
  onError: (error: unknown) => void,
): Promise<SearchAnswer> {
  try {
    const [found, open] = await Promise.all([
      searchHost(api, query, onError),
      tabs,
    ]);
    return {
      hits: withTabHits(found.hits, open),
      totals: { ...found.totals, tab: open.length },
    };
  } catch (error) {
    const open = await tabs;
    if (open.length === 0) throw error;
    onError(error);
    return { hits: open, totals: { tab: open.length } };
  }
}
