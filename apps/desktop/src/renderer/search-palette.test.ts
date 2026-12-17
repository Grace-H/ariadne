// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPageEditor } from '@ariadne/editor';
import * as Y from 'yjs';
import {
  chips,
  headings,
  kindTab,
  scope,
  input,
  methods,
  offers,
  openTab,
  press,
  setUp,
} from './search-palette-test-setup.ts';
import { requestSearch } from './search-request.ts';
import type { RecentItem } from '@ariadne/contracts';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('search palette', () => {
  it.each([
    ['Insert block equation', 'mathBlock'],
    ['Insert inline equation', 'mathInline'],
    ['Insert diagram', 'codeBlock'],
  ])(
    'runs %s at the cursor in the editor that opened search',
    async (title, node) => {
      const t = setUp();
      const makeEditor = () =>
        createPageEditor({
          element: document.body.appendChild(document.createElement('div')),
          doc: new Y.Doc(),
        });
      const page = makeEditor();
      const task = makeEditor();
      t.setEditors(page, task);
      try {
        await t.type('> ' + title);
        expect(t.rows()).toEqual([]);
        t.palette.hide();
        for (const editor of [page, task]) {
          editor.commands.setContent('<p>beforeafter</p>');
          editor.commands.setTextSelection(7);
          editor.view.focus();
          await t.type('> ' + title);
          expect(t.rows()).toEqual([title]);
          t.enter();
          await vi.advanceTimersByTimeAsync(0);
          const doc = editor.state.doc;
          const parent = node === 'mathInline' ? doc.child(0) : doc;
          expect(parent.child(0).textContent).toBe('before');
          expect(parent.child(1).type.name).toBe(node);
          expect(parent.child(2).textContent).toBe('after');
          if (node === 'codeBlock') {
            expect(parent.child(1).attrs.language).toBe('mermaid');
            expect(editor.state.selection.$from.parent).toBe(parent.child(1));
            await t.type('> Insert diagram');
            expect(t.rows()).toEqual([]);
            t.palette.hide();
          } else {
            expect(document.activeElement).toBe(
              editor.view.dom.querySelector('.math-source textarea'),
            );
          }
        }
      } finally {
        page.destroy();
        task.destroy();
      }
    },
  );

  it('lists a command whose title starts with the text before what search found, and runs it', async () => {
    const t = setUp();
    await t.type('new task');
    expect(t.rows()).toEqual(['New task', 'New task ideas']);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.newTask).toHaveBeenCalledTimes(1);
  });

  it('lists only commands after >, without asking the host', async () => {
    const t = setUp();
    await t.type('> new');
    expect(t.rows()).toEqual(['New task']);
    expect(t.call).not.toHaveBeenCalled();
  });

  it('finds bookmarks and visited pages, and opens one in a tab of its profile', async () => {
    const t = setUp();
    t.answers['pages.search'] = [];
    t.answers['browserHistory.suggest'] = [
      { url: 'https://docs.godotengine.org/', title: 'Docs', bookmarked: true },
      {
        url: 'https://godotengine.org/',
        title: 'Godot Engine',
        bookmarked: false,
        profile: 'p-1',
        visitedAt: '2026-12-09T10:00:00.000Z',
      },
    ];
    await t.type('godot');
    expect(t.sources).toHaveBeenCalledWith('browserHistory.suggest', {
      query: 'godot',
      limit: 5,
    });
    expect(t.rows()).toEqual([
      'DocsBookmarkdocs.godotengine.org',
      'Godot EngineVisitedgodotengine.org',
    ]);
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.browserAction).toHaveBeenCalledWith({
      type: 'open',
      text: 'https://godotengine.org/',
      profile: 'p-1',
    });
    expect(t.showView).toHaveBeenCalledWith('browser');
  });

  it('toggles picture in picture for the shown web tab', async () => {
    const t = setUp();
    document.body.appendChild(document.createElement('main')).dataset.view =
      'browser';
    t.browser.push({
      version: 2,
      activeId: 'b',
      tabs: [
        openTab('a', { url: 'https://a.example/' }),
        openTab('b', { url: 'https://b.example/' }),
      ],
    });
    await t.type('>picture in picture');
    expect(t.rows()[0]).toBe('Picture in picture');
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.browserAction).toHaveBeenCalledWith({
      type: 'picture-in-picture',
      id: 'b',
    });
  });

  it('finds open tabs by title or address, marked Tab, first among web results, and shows one', async () => {
    const t = setUp();
    t.answers['pages.search'] = [];
    t.answers['browserHistory.suggest'] = [
      { url: 'https://godotengine.org/', title: 'Godot', bookmarked: true },
      { url: 'https://godot.example/docs', title: 'Docs', bookmarked: false },
    ];
    t.browser.push({
      version: 2,
      activeId: 'tab-1',
      tabs: [
        openTab('tab-1', { url: 'https://news.example/', title: 'News' }),
        openTab('tab-2', { url: 'https://godot.example/docs', title: 'Docs' }),
        openTab('tab-3', {
          url: 'https://music.example/',
          title: 'Godot soundtrack',
          audible: true,
        }),
        openTab('tab-4', { url: '' }),
      ],
    });
    await t.type('godot');
    expect(t.rows()).toEqual([
      'Godot soundtrackmusic.example · Playing sound',
      'Docsgodot.example/docs',
      'GodotBookmarkgodotengine.org',
      // Found by its words, as commands are.
      'Mute tab: Godot soundtrack',
    ]);
    expect(
      [...document.querySelectorAll('.hit-title mark')].map(
        (m) => m.textContent,
      ),
    ).toEqual(['Godot']);
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.browserAction).toHaveBeenCalledWith({
      type: 'show',
      id: 'tab-2',
    });
    expect(t.showView).toHaveBeenCalledWith('browser');
  });

  it('ranks tabs together and shows a matching tab in its own window even with the same local id', async () => {
    const t = setUp();
    const local = openTab('tab-1', {
      url: 'https://radio.example/',
      title: 'News',
    });
    t.browser.push({ version: 2, activeId: local.id, tabs: [local] });
    t.getOtherTabs.mockResolvedValue([
      { ...local, windowId: 7, title: 'Radio', muted: true },
    ]);
    await t.type('tab: radio');
    expect(t.rows()).toEqual([
      'RadioOther window · radio.example · Muted',
      'Newsradio.example',
    ]);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.showOtherTab).toHaveBeenCalledWith(7, 'tab-1');
    expect(t.showView).not.toHaveBeenCalled();
    expect(t.browserAction).not.toHaveBeenCalled();
  });

  it('says no tabs are open only when no window has any, not when words match none', async () => {
    const t = setUp();
    await t.type('tab:');
    expect(document.querySelector('.palette-empty')?.textContent).toContain(
      'No tabs are open in the Browser',
    );
    await t.type('tab: nomatch');
    expect(document.querySelector('.palette-empty')?.textContent).not.toContain(
      'No tabs are open',
    );
  });

  it('reports a tab closed in another window since the search', async () => {
    const t = setUp();
    t.getOtherTabs.mockResolvedValue([
      {
        ...openTab('tab-1', { url: 'https://radio.example/', title: 'Radio' }),
        windowId: 8,
      },
    ]);
    t.showOtherTab.mockResolvedValue(false);
    await t.type('tab:');
    expect(t.rows()).toEqual(['RadioOther window · radio.example']);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.shell.showError).toHaveBeenCalledWith(
      new Error('That tab was closed.'),
    );
  });

  it('still lists open tabs when the host can’t search, and says a closed one is gone', async () => {
    const t = setUp();
    t.call.mockImplementation(async () => {
      throw new Error('The host is away.');
    });
    t.browser.push({
      version: 2,
      activeId: 'a',
      tabs: [openTab('a', { url: 'https://radio.example/', title: 'Radio' })],
    });
    await t.type('radio');
    expect(t.rows()).toEqual(['Radioradio.example']);
    expect(t.shell.showError).toHaveBeenCalled();
    t.browser.push({ version: 3, activeId: undefined, tabs: [] });
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.browserAction).not.toHaveBeenCalled();
    expect(t.shell.showError).toHaveBeenLastCalledWith(
      new Error('That tab was closed.'),
    );
  });

  it('lists every open tab for tab:, and says when none is open', async () => {
    const t = setUp();
    await t.type('tab:');
    expect(kindTab()).toBe('Browser');
    expect(document.querySelector('.palette-empty')?.textContent).toBe(
      'No tabs are open in the Browser. Open one there with Ctrl+T.',
    );
    t.browser.push({
      version: 2,
      activeId: 'a',
      tabs: [
        openTab('a', { url: 'https://a.example/', title: 'A' }),
        openTab('b', { url: 'https://b.example/', title: 'B', muted: true }),
      ],
    });
    t.call.mockClear();
    t.sources.mockClear();
    await t.type('tab:');
    expect(t.rows()).toEqual(['Aa.example', 'Bb.example · Muted']);
    // The host is asked only for the other tabs' counts.
    expect(t.sources).not.toHaveBeenCalledWith(
      'browserHistory.suggest',
      expect.objectContaining({ limit: 50 }),
    );
    await t.type('tab: after:yesterday');
    expect(document.querySelector('.palette-empty')?.textContent).toBe(
      'Open tabs have no date. Remove the date filter to find them.',
    );
  });

  it('mutes a tab playing sound, or unmutes a muted one, by its title', async () => {
    const t = setUp();
    t.browser.push({
      version: 2,
      activeId: 'a',
      tabs: [
        openTab('a', {
          url: 'https://a.example/',
          title: 'Radio',
          audible: true,
        }),
        openTab('b', {
          url: 'https://b.example/',
          title: 'Video',
          muted: true,
        }),
      ],
    });
    await t.type('mute');
    expect(t.rows()[0]).toBe('Mute tab: Radio');
    expect(t.rows()).toContain('Unmute tab: Video');
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.browserAction).toHaveBeenCalledWith({ type: 'mute', id: 'a' });
  });

  it('offers the active site even when silent and marks a site-muted tab in search', async () => {
    const t = setUp();
    t.answers['pages.search'] = [];
    const radio = openTab('b', {
      url: 'https://radio.example:8000/live',
      title: 'Radio',
    });
    const other = openTab('a', { url: 'https://news.example/' });
    t.browser.push({ version: 2, activeId: 'b', tabs: [other, radio] });
    await t.type('mute site');
    expect(t.rows()).toEqual(['Mute this site']);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.browserAction).toHaveBeenCalledWith({
      type: 'mute-site',
      id: 'b',
      site: 'radio.example',
    });
    t.browser.push({
      version: 3,
      activeId: 'b',
      tabs: [other, { ...radio, siteMuted: true, muted: true }],
    });
    await t.type('radio');
    expect(t.rows()).toContain('Radioradio.example:8000/live · Muted');
    await t.type('mute site');
    expect(t.rows()).toEqual(['Unmute this site']);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.browserAction).toHaveBeenCalledWith({
      type: 'unmute-site',
      id: 'b',
      site: 'radio.example',
    });
  });

  it('marks the words that matched in titles of pages and tasks', async () => {
    const t = setUp();
    t.answers['pages.search'] = [
      {
        id: 'p1',
        title: 'Planning',
        titleMatch: '\u0002Planning\u0003',
        snippet: '',
      },
    ];
    t.answers['tasks.search'] = [
      {
        id: 't1',
        key: 'T-1',
        title: 'Hang the lantern',
        status: 'todo',
        titleMatch: 'Hang the \u0002lantern\u0003',
      },
    ];
    await t.type('lan');
    // The page whose title matched is the top result.
    expect(headings()).toEqual(['Top result', 'Tasks']);
    expect(t.rows()).toEqual(['Planning', 'Hang the lanternT-1To do']);
    const marks = [...document.querySelectorAll('.hit-title mark')];
    expect(marks.map((mark) => mark.textContent)).toEqual([
      'Planning',
      'lantern',
    ]);
  });

  it('shows places before snippets in Ctrl+K and a requested search', async () => {
    const t = setUp();
    const place = 'Game › ' + 'Long name '.repeat(20) + 'Design';
    const page = { id: 'p1', title: 'Notes', snippet: 'detail', place };
    t.answers['pages.search'] = [page];
    t.answers['tasks.search'] = [
      { id: 't1', title: 'Notes', key: 'T-1', place: 'Game' },
    ];
    t.answers['conversations.search'] = [
      { id: 'c1', title: 'Notes', place: 'Work', messageId: null },
    ];
    t.answers['search.meaning'] = {
      state: 'ready',
      hits: [{ ...page, kind: 'page', id: 'p2', place: 'Game › Art' }],
    };
    await t.type('notes');
    const places = () =>
      [...document.querySelectorAll('.hit-place')].map(
        (line) => line.textContent,
      );
    // The first page is the top result; the related one stays with Pages.
    expect(places()).toEqual([place, 'Game › Art', 'Game', 'Work']);
    const line = document.querySelector<HTMLElement>(
      '[data-kind=page] .hit-place',
    )!;
    expect(line.title).toBe(place);
    expect(
      document.querySelector('[data-kind=page] .hit-snippet')?.textContent,
    ).toBe('detail');
    t.palette.hide();
    requestSearch({ kind: 'page' }, 'notes');
    await vi.advanceTimersByTimeAsync(100);
    expect(places()).toEqual([place, 'Game › Art']);
  });

  it('finds mail, marked Mail, after pages and opens it in Mail', async () => {
    const t = setUp();
    t.answers['mail.search'] = [
      {
        id: 7,
        from: { name: 'Ann Lee', address: 'ann@example.com' },
        subject: 'Lunch',
        date: '2026-12-10T08:00:00.000Z',
        seen: false,
        snippet: '\u0002Ann\u0003 Lee',
      },
    ];
    t.answers['pages.search'] = [
      { id: 'p1', title: 'Annual plan', snippet: '' },
    ];
    await t.type('ann');
    expect(t.sources).toHaveBeenCalledWith('mail.search', {
      query: 'ann',
      limit: 5,
    });
    expect(t.rows()).toEqual(['Annual plan', 'LunchInboxAnn Lee']);
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.openMail).toHaveBeenCalledWith(7);
  });

  it('finds agent runs, marked Run, after pages and opens one in Agent runs', async () => {
    const t = setUp();
    const id = '00000000-0000-4000-8000-000000000009';
    t.answers['runs.search'] = [
      {
        id,
        title: 'Fix the jump',
        projectId: 'game',
        connection: 'claude',
        status: 'done',
        review: null,
        createdAt: '2026-12-10T08:00:00.000Z',
        snippet: 'the \u0002gravity\u0003 was off',
      },
    ];
    t.answers['pages.search'] = [];
    await t.type('gravity');
    expect(t.sources).toHaveBeenCalledWith('runs.search', {
      query: 'gravity',
      limit: 5,
    });
    expect(t.rows()).toEqual(['Fix the jumpthe gravity was off']);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.openRun).toHaveBeenCalledWith(id);
  });

  it('asks the host for a few tasks, lists them before pages and opens one', async () => {
    const t = setUp();
    const id = '00000000-0000-4000-8000-000000000003';
    t.answers['tasks.search'] = [
      { id, key: 'T-3', title: 'Plan new task flow', status: 'todo' },
    ];
    await t.type('new task');
    expect(t.sources).toHaveBeenCalledWith('tasks.search', {
      query: 'new task',
      limit: 5,
    });
    expect(t.call).not.toHaveBeenCalledWith('tasks.list');
    // The command whose title starts as typed is the top result.
    expect(headings()).toEqual(['Top result', 'Pages', 'Tasks']);
    expect(t.rows()).toEqual([
      'New task',
      'New task ideas',
      'Plan new task flowT-3To do',
    ]);
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.showTasks).toHaveBeenCalledWith(id);
  });

  it('finds an attached PDF without a linked folder and opens the stored file on Enter', async () => {
    const t = setUp();
    t.shell.selectedProject = undefined;
    t.answers['search.attachments'] = [
      { id: 'pdf', name: 'Report.pdf', snippet: 'A \u0002rare\u0003 bird' },
    ];
    await t.type('file: rare');
    expect(t.rows()).toEqual(['Report.pdfAttachmentA rare bird']);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.openFile).toHaveBeenCalledWith({ id: 'pdf', name: 'Report.pdf' });
    expect(t.openProjectFile).not.toHaveBeenCalled();
  });

  it('adds lines inside the chosen project’s files after pages, and opens the file', async () => {
    const t = setUp();
    t.answers['pages.search'] = [
      { id: 'p1', title: 'Spawn notes', snippet: '' },
    ];
    t.answers['projectFiles.searchText'] = {
      hits: [
        {
          path: '/work/ember/Scripts/Director.cs',
          folder: '/work/ember',
          within: 'Scripts/Director.cs',
          line: 42,
          text: '    void SpawnWave() {',
          marks: [{ start: 9, end: 14 }],
        },
      ],
      truncated: false,
      folders: [],
    };
    await t.type('spawn');
    expect(t.call).toHaveBeenCalledWith('projectFiles.searchText', {
      projectId: 'game',
      query: 'spawn',
    });
    expect(t.rows()).toEqual([
      'Spawn notes',
      'Director.cs:42void SpawnWave() {',
    ]);
    expect(document.querySelector('li[data-kind=file] mark')?.textContent).toBe(
      'Spawn',
    );
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.openProjectFile).toHaveBeenCalledWith({
      path: '/work/ember/Scripts/Director.cs',
      show: false,
    });
  });

  it('does not look inside files for All projects, a project without folders, or a short query', async () => {
    const t = setUp();
    await t.type('sp');
    t.shell.selectedProject = 'empty';
    await t.type('spawn');
    t.shell.selectedProject = undefined;
    await t.type('spawn');
    expect(t.call).not.toHaveBeenCalledWith(
      'projectFiles.searchText',
      expect.anything(),
    );
  });

  it('looks inside the shared files of a project without linked folders', async () => {
    const t = setUp();
    t.sharedFolders.set('empty', {
      projectId: 'empty',
      state: 'ready',
      path: '/docs/Ariadne/Notes',
      files: 2,
      more: false,
      newFiles: 0,
      searchInside: true,
    });
    t.shell.selectedProject = 'empty';
    await t.type('spawn');
    expect(t.call).toHaveBeenCalledWith('projectFiles.searchText', {
      projectId: 'empty',
      query: 'spawn',
    });
  });

  it('shows pages without waiting for files', async () => {
    const t = setUp();
    const host = t.call.getMockImplementation()!;
    t.call.mockImplementation(async (method: string, params?: unknown) => {
      if (method === 'projectFiles.searchText') return new Promise(() => {});
      return host(method, params);
    });
    await t.type('new task');
    expect(t.rows()).toEqual(['New task', 'New task ideas']);
  });

  it('still lists pages when file search fails', async () => {
    const t = setUp();
    const host = t.call.getMockImplementation()!;
    t.call.mockImplementation(async (method: string, params?: unknown) => {
      if (method === 'projectFiles.searchText') throw new Error('gone');
      return host(method, params);
    });
    await t.type('new task');
    expect(t.rows()).toEqual(['New task', 'New task ideas']);
  });

  it('still lists pages when mail search fails', async () => {
    const t = setUp();
    t.answers['mail.search'] = new Error('mail is away');
    await t.type('new task');
    expect(t.rows()).toEqual(['New task', 'New task ideas']);
  });
});

describe('search palette filters', () => {
  it('narrows to a kind typed in the box, as its tab, listing up to 50', async () => {
    const t = setUp();
    await t.type('page: new');
    expect(input().value).toBe('new');
    expect(kindTab()).toBe('Pages');
    expect(chips()).toEqual([]);
    expect(t.sources).toHaveBeenCalledWith('pages.search', {
      query: 'new',
      limit: 50,
    });
    // The other kinds are asked for their tabs' counts alone.
    expect(t.sources).toHaveBeenCalledWith('tasks.search', {
      query: 'new',
      limit: 1,
    });
    // A narrowed search lists no commands, and no other kind.
    expect(t.rows()).toEqual(['New task ideas']);
    expect(headings()).toEqual([]);
  });

  it('keeps to a project typed with #, its chats included, leaving out mail and sites', async () => {
    const t = setUp();
    await t.type('#ember run plan');
    expect(scope()).toBe('Ember Run');
    expect(chips()).toEqual([]);
    expect(input().value).toBe('plan');
    expect(t.sources).toHaveBeenCalledWith('pages.search', {
      query: 'plan',
      limit: 20,
      projectId: 'game',
    });
    // A project narrows: more tasks than the usual five.
    expect(t.sources).toHaveBeenCalledWith('tasks.search', {
      query: 'plan',
      limit: 20,
      projectId: 'game',
    });
    expect(t.sources).toHaveBeenCalledWith('conversations.search', {
      query: 'plan',
      limit: 5,
      projectId: 'game',
    });
    expect(methods(t.sources)).not.toContain('mail.search');
    expect(methods(t.sources)).not.toContain('browserHistory.suggest');
  });

  it('offers projects after #, and Tab picks the first', async () => {
    const t = setUp();
    await t.type('plan #emb');
    expect(offers()).toEqual(['#Ember Run']);
    await press('Tab');
    expect(scope()).toBe('Ember Run');
    expect(kindTab()).toBe('All');
    expect(input().value).toBe('plan ');
    expect(t.call).toHaveBeenLastCalledWith(
      'search.meaning',
      expect.objectContaining({ projectId: 'game' }),
    );
  });

  it('opens kept to the chosen project from the sidebar, and widens to all in one press', async () => {
    const t = setUp();
    document.querySelector<HTMLButtonElement>('#project-search')!.click();
    await vi.advanceTimersByTimeAsync(100);
    expect(scope()).toBe('Ember Run');
    const widen = document.querySelector<HTMLButtonElement>('.palette-widen')!;
    expect(widen.hidden).toBe(false);
    // Before anything is typed, the project's latest pages and tasks.
    expect(t.sources).toHaveBeenCalledWith('pages.search', {
      query: '',
      limit: 20,
      projectId: 'game',
    });
    await t.type('plan');
    expect(t.call).toHaveBeenLastCalledWith(
      'search.meaning',
      expect.objectContaining({ projectId: 'game' }),
    );
    t.call.mockClear();
    t.sources.mockClear();
    widen.click();
    await vi.advanceTimersByTimeAsync(400);
    expect(scope()).toBeUndefined();
    expect(widen.hidden).toBe(true);
    expect(input().value).toBe('plan');
    expect(document.activeElement).toBe(input());
    expect(t.sources).toHaveBeenCalledWith('tasks.search', {
      query: 'plan',
      limit: 5,
    });
    // Ctrl+Z puts the project back.
    await press('z', { ctrlKey: true });
    expect(scope()).toBe('Ember Run');
  });

  it('searches everything from the sidebar under All projects, and from the title bar always', async () => {
    const t = setUp();
    t.shell.selectedProject = undefined;
    document.querySelector<HTMLButtonElement>('#project-search')!.click();
    expect(scope()).toBeUndefined();
    t.palette.hide();
    t.shell.selectedProject = 'game';
    document.querySelector<HTMLButtonElement>('#search')!.click();
    expect(scope()).toBeUndefined();
  });

  it('runs Search this project from its key, narrowing a search already open, and searches everything under All projects', async () => {
    const t = setUp();
    const command = () =>
      t.shell.commands.list().find((each) => each.id === 'search.project')!;
    expect(command().key).toBe('shift+f');
    document.querySelector<HTMLButtonElement>('#search')!.click();
    await t.type('plan');
    expect(scope()).toBeUndefined();
    command().run();
    await vi.advanceTimersByTimeAsync(100);
    expect(scope()).toBe('Ember Run');
    expect(input().value).toBe('plan');
    t.palette.hide();
    t.shell.selectedProject = undefined;
    command().run();
    expect(scope()).toBeUndefined();
  });

  it('keeps to days from after: and before:, from local midnight', async () => {
    vi.setSystemTime(new Date(2026, 11, 11, 15, 0));
    const t = setUp();
    await t.type('after:yesterday before:today plan');
    expect(chips()).toEqual(['From yesterday', 'Before today']);
    expect(t.sources).toHaveBeenCalledWith('mail.search', {
      query: 'plan',
      limit: 5,
      after: new Date(2026, 11, 10).toISOString(),
      before: new Date(2026, 11, 11).toISOString(),
    });
    // Lines in files have no date.
    expect(methods(t.call)).not.toContain('projectFiles.searchText');
  });

  it('turns status:, priority:, from: and is: into chips and asks only the kinds that have them', async () => {
    const t = setUp();
    await t.type('plan status:doing priority:high is:open ');
    expect(chips()).toEqual(['Status: In progress', 'Priority: High', 'Open']);
    expect(methods(t.sources)).toContain('tasks.search');
    for (const method of ['pages.search', 'mail.search', 'runs.search'])
      expect(methods(t.sources)).not.toContain(method);
    // Lines in files and open tabs hold no task state.
    expect(methods(t.call)).not.toContain('projectFiles.searchText');
  });

  it('offers a filter name as letters are typed, Tab takes it and then its first value', async () => {
    const t = setUp();
    await t.type('plan st');
    expect(offers()).toEqual(['status:']);
    await press('Tab');
    expect(input().value).toBe('plan status:');
    expect(offers()).toEqual(['To do', 'In progress', 'Done']);
    await press('Tab');
    expect(chips()).toEqual(['Status: To do']);
    expect(input().value).toBe('plan ');
  });

  it('lists every filter for ? in an empty box, and a click types the one picked', async () => {
    const t = setUp();
    await t.type('?');
    expect(offers()).toEqual(
      expect.arrayContaining(['status:', 'is:', 'from:']),
    );
    const pick = [
      ...document.querySelectorAll<HTMLButtonElement>('.palette-suggestion'),
    ].find((each) => each.textContent === 'priority:')!;
    pick.click();
    await vi.advanceTimersByTimeAsync(100);
    expect(input().value).toBe('priority:');
    expect(offers()).toContain('Urgent');
  });

  it('shows "a phrase", -word and in:title as chips and sends the host the same words', async () => {
    const t = setUp();
    await t.type('plan "lantern festival" -boss in:title ');
    expect(chips()).toEqual(['“lantern festival”', '−boss', 'Title only']);
    for (const method of ['pages.search', 'tasks.search', 'runs.search']) {
      expect(t.sources).toHaveBeenCalledWith(
        method,
        expect.objectContaining({
          query: 'plan "lantern festival" -boss in:title',
        }),
      );
    }
    // Sites are matched by words alone, so they are not asked.
    expect(methods(t.sources)).not.toContain('browserHistory.suggest');
    // A second phrase joins the first chip; Backspace takes the lot off.
    await t.type('"cave" ');
    // A chip set again moves last, and Backspace takes the last one off.
    expect(chips()).toEqual([
      '−boss',
      'Title only',
      '“lantern festival” “cave”',
    ]);
    input().setSelectionRange(0, 0);
    await press('Backspace');
    expect(chips()).toEqual(['−boss', 'Title only']);
    await press('z', { ctrlKey: true });
    expect(chips()).toEqual([
      '−boss',
      'Title only',
      '“lantern festival” “cave”',
    ]);
  });

  it('keeps a settled -word while another is typed, and leaves tabs and files out', async () => {
    const t = setUp();
    await t.type('-boss -fo');
    expect(chips()).toEqual(['−boss']);
    expect(t.sources).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ query: '-boss -fo' }),
    );
    expect(methods(t.call)).not.toContain('projectFiles.searchText');
    expect(methods(t.call)).not.toContain('search.meaning');
  });

  it('narrows by a phrase alone, and by one still being typed', async () => {
    const t = setUp();
    await t.type('"lantern fest');
    // Still being typed: shown, not yet a chip, and the box keeps its words.
    expect(
      [...document.querySelectorAll('.filter-chip[data-pending]')].map(
        (chip) => chip.textContent,
      ),
    ).toEqual(['“lantern fest”']);
    expect(input().value).toBe('"lantern fest');
    expect(t.sources).toHaveBeenCalledWith(
      'pages.search',
      expect.objectContaining({ query: '"lantern fest"' }),
    );
  });

  it('lists the latest in scope when only filters are given', async () => {
    const t = setUp();
    await t.type('task:');
    expect(kindTab()).toBe('Tasks');
    expect(t.sources).toHaveBeenCalledWith('tasks.search', {
      query: '',
      limit: 50,
    });
  });

  it('takes the last chip off with Backspace and puts it back with Ctrl+Z', async () => {
    const t = setUp();
    await t.type('page: #ember run ');
    const narrowed = () => [kindTab(), scope()];
    expect(narrowed()).toEqual(['Pages', 'Ember Run']);
    input().setSelectionRange(0, 0);
    await press('Backspace');
    expect(narrowed()).toEqual(['Pages', undefined]);
    expect(
      document.querySelector('.palette-filters [role=status]')?.textContent,
    ).toContain('#Ember Run filter removed');
    await press('z', { ctrlKey: true });
    expect(narrowed()).toEqual(['Pages', 'Ember Run']);
    await press('Backspace');
    await press('Backspace');
    expect(narrowed()).toEqual(['All', undefined]);
    // Nothing left to search for: the palette offers what it does at first.
    expect(t.rows()).toEqual([
      'Ask the assistant about this page',
      'New task in Ember Run',
    ]);
  });

  it('takes a chip off when its × is pressed, keeping focus in the box', async () => {
    const t = setUp();
    await t.type('in:title docs');
    expect(chips()).toEqual(['Title only']);
    document.querySelector<HTMLButtonElement>('.search-chip-remove')!.click();
    await vi.advanceTimersByTimeAsync(100);
    expect(chips()).toEqual([]);
    expect(document.activeElement).toBe(input());
    expect(t.rows()).toEqual(['New task ideas']);
  });

  it('finds chat conversations, marked Chat, and opens one at the message that matched', async () => {
    const t = setUp();
    t.answers['conversations.search'] = [
      {
        id: 'c-1',
        title: 'Cave ideas',
        snippet: 'how deep is the \u0002cave\u0003',
        messageId: 12,
        updatedAt: '2026-12-10T08:00:00.000Z',
      },
    ];
    await t.type('chat: cave');
    expect(t.rows()).toEqual(['Cave ideashow deep is the cave']);
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.openConversation).toHaveBeenCalledWith('c-1', 12);
  });

  it('says why a narrowed search can find nothing', async () => {
    const t = setUp();
    t.shell.selectedProject = undefined;
    await t.type('file: spawn');
    expect(document.querySelector('.palette-empty')?.textContent).toBe(
      'No matching PDF attachments. Choose a project with folders to search its files too.',
    );
    await t.type('#ember run mail: ann');
    expect(document.querySelector('.palette-empty')?.textContent).toBe(
      'Mail has no project. Remove the project filter to find them.',
    );
  });

  it('starts with no filters each time it opens, and reads none after >', async () => {
    const t = setUp();
    await t.type('page: plan');
    await press('Escape');
    await t.type('> page: new');
    expect(chips()).toEqual([]);
    expect(t.rows()).toEqual([]);
    await t.type('new');
    expect(chips()).toEqual([]);
  });
});

describe('search palette before anything is typed', () => {
  const opened: RecentItem[] = [
    { kind: 'page', id: 'p-now', title: 'Level ideas' },
    { kind: 'task', id: 't-1', title: 'Fix the jump', key: 'T-4' },
    { kind: 'conversation', id: 'c-1', title: 'Boss fight' },
    { kind: 'page', id: 'p-old', title: 'Old plan' },
  ];
  const sections = () =>
    [...document.querySelectorAll('#palette-results [role=group]')].map(
      (group) => [
        group.querySelector('.palette-heading')?.textContent,
        [...group.querySelectorAll('[role=option]')].length,
      ],
    );

  it('lists what was opened lately, less the page in front, then suggestions', async () => {
    const t = setUp({ opened, openNow: { kind: 'page', id: 'p-now' } });
    await t.type('');
    expect(t.rows()).toEqual([
      'Fix the jumpT-4',
      'Boss fight',
      'Old plan',
      'Ask the assistant about this page',
      'New task in Ember Run',
    ]);
    expect(sections()).toEqual([
      ['Recent', 3],
      ['Suggested', 2],
    ]);
    // Groups are named for screen readers.
    const group = document.querySelector('#palette-results [role=group]')!;
    expect(
      document.getElementById(group.getAttribute('aria-labelledby')!)
        ?.textContent,
    ).toBe('Recent');
    expect(t.call).not.toHaveBeenCalled();
  });

  it('opens the first recent item with Enter at once, and a suggestion with the arrows', async () => {
    const t = setUp({ opened, openNow: { kind: 'page', id: 'p-now' } });
    await t.type('');
    t.enter();
    expect(t.showTasks).toHaveBeenCalledWith('t-1');
    await t.type('');
    for (let i = 0; i < 4; i++) {
      input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    }
    t.enter();
    expect(t.newTask).toHaveBeenCalledTimes(1);
  });

  it('opens the visible recent row when the box is cleared before the search starts', async () => {
    const t = setUp({ opened, openNow: { kind: 'page', id: 'p-now' } });
    await t.type('');
    t.call.mockClear();
    t.sources.mockClear();
    input().value = 'boss';
    input().dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(10);
    input().value = '';
    input().dispatchEvent(new Event('input'));
    t.enter();
    await vi.runAllTimersAsync();
    expect(t.call).not.toHaveBeenCalled();
    expect(t.showTasks).toHaveBeenCalledWith('t-1');
  });

  it('opens a recent conversation in the Assistant', async () => {
    const t = setUp({ opened: [opened[2]!] });
    await t.type('');
    t.enter();
    expect(t.openConversation).toHaveBeenCalledWith('c-1', undefined);
  });

  it('opens a recent message in Mail and a recent run in Agent runs, less the one in front', async () => {
    const run = '00000000-0000-4000-8000-000000000009';
    const t = setUp({
      opened: [
        { kind: 'mail', id: '7', title: 'Invoice' },
        { kind: 'run', id: run, title: 'Fix login' },
      ],
    });
    await t.type('');
    expect(t.rows().slice(0, 2)).toEqual(['Invoice', 'Fix login']);
    t.enter();
    expect(t.openMail).toHaveBeenCalledWith(7);

    document.body.insertAdjacentHTML('beforeend', '<main data-view="mail">');
    t.state.openNow = { kind: 'mail', id: '7' };
    await t.type('');
    expect(t.rows()[0]).toBe('Fix login');
    t.enter();
    expect(t.openRun).toHaveBeenCalledWith(run);
  });

  it('leaves out items of archived projects', async () => {
    const t = setUp({ opened });
    Object.assign(t.shell, {
      archivedProjects: [{ id: 'old', name: 'Old' }],
      pagesById: new Map([['p-old', { id: 'p-old', projectId: 'old' }]]),
      taskList: [{ id: 't-1', projectId: 'old' }],
    });
    await t.type('');
    expect(t.rows().slice(0, 2)).toEqual(['Level ideas', 'Boss fight']);
  });

  it('keeps the page behind another view, and leaves out the conversation in front', async () => {
    const t = setUp({ opened, openNow: { kind: 'page', id: 'p-now' } });
    document.body.insertAdjacentHTML('beforeend', '<main data-view="mail">');
    await t.type('');
    expect(t.rows()[0]).toBe('Level ideas');
    document.querySelector('main')!.dataset.view = 'chat';
    t.state.openNow = { kind: 'conversation', id: 'c-1' };
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await t.type('');
    expect(t.rows()).not.toContain('Boss fight');
  });

  it('points the box at a row in the second group', async () => {
    const t = setUp({ opened: [opened[3]!] });
    await t.type('');
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    const id = input().getAttribute('aria-activedescendant')!;
    const row = document.getElementById(id)!;
    expect(row.closest('[role=group]')?.textContent).toContain('Suggested');
    expect(row.getAttribute('aria-selected')).toBe('true');
  });

  it('does not offer the assistant while its panel shows', async () => {
    const t = setUp({ assistantOpen: true });
    await t.type('');
    expect(t.rows()).toEqual(['New task in Ember Run']);
  });
});
