// @vitest-environment happy-dom
import type { ListChange, Page, Project } from '@ariadne/contracts';
import { createPageEditor } from '@ariadne/editor';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCommandRegistry } from '../commands/registry.ts';
import type { NoticeAction } from '../notice.ts';
import { latestAnswer } from '../latest-answer.ts';
import { createPageSidebar } from './page-sidebar.ts';
import type { Shell } from '../shell.ts';

const GAME = '00000000-0000-4000-8000-000000000001';
const LEVELS = '00000000-0000-4000-8000-000000000002';
const BOSSES = '00000000-0000-4000-8000-000000000003';
const NOTES = '00000000-0000-4000-8000-000000000004';
const RECIPES = '00000000-0000-4000-8000-000000000005';
const SOUP = '00000000-0000-4000-8000-000000000006';
const NEW = '00000000-0000-4000-8000-000000000007';
const GONE = '00000000-0000-4000-8000-000000000008';
const LOOM = '00000000-0000-4000-8000-0000000000aa';

const page = (id: string, title: string, more: Partial<Page> = {}): Page => ({
  id,
  parentId: null,
  title,
  icon: '',
  position: 0,
  isTemplate: false,
  isDatabase: false,
  archivedAt: null,
  projectId: null,
  createdAt: '2026-12-11T00:00:00.000Z',
  updatedAt: '2026-12-11T00:00:00.000Z',
  ...more,
});

/**
 * Game (in Loom) holds Levels and Bosses; Notes is a template; Recipes is a
 * database with one row. The host answers at once and keeps the pages.
 */
function setup() {
  document.body.innerHTML = `
    <nav>
      <button id="new-page">New page</button>
      <button id="new-from-template"></button>
      <div id="template-menu" hidden></div>
      <div class="section-head" id="pages-head">
        <button id="pages-fold" aria-expanded="true">Pages</button>
        <button id="pages-add"></button>
      </div>
      <ul id="page-tree" role="tree"></ul>
      <p id="empty" hidden></p>
      <details id="archive"></details>
      <details id="trash"></details>
    </nav>
    <main><article id="page">
      <button id="page-icon"></button>
      <button id="add-page-icon"></button>
      <span id="page-archived" hidden></span>
      <button id="page-actions"></button>
      <button id="page-template" aria-pressed="false">Template</button>
      <button id="page-database" aria-pressed="false">Database</button>
      <textarea id="page-title"></textarea>
      <section id="row-properties" hidden></section>
      <section id="database-table" hidden></section>
      <aside id="row-peek" hidden></aside>
    </article></main>`;
  let stored: Page[] = [
    page(GAME, 'Game', { projectId: LOOM, position: 0 }),
    page(LEVELS, 'Levels', { parentId: GAME, projectId: LOOM, position: 0 }),
    page(BOSSES, 'Bosses', { parentId: GAME, projectId: LOOM, position: 1 }),
    page(NOTES, 'Notes', { position: 1, isTemplate: true }),
    page(RECIPES, 'Recipes', { position: 2, isDatabase: true }),
    page(SOUP, 'Soup', { parentId: RECIPES, position: 0 }),
  ];
  let trashed = [
    {
      id: GONE,
      title: 'Old level',
      projectId: LOOM,
      trashedAt: '2026-12-11T09:00:00.000Z',
      subpages: 0,
    },
  ];
  const calls: { method: string; params: unknown }[] = [];
  const hostEvents: ((event: unknown) => void)[] = [];
  /** What `pages.create` waits for; `slowCreate` swaps in one the test opens. */
  const host = { holdCreate: Promise.resolve(), kept: [] as string[] };
  const slowCreate = () => {
    let open = () => {};
    host.holdCreate = new Promise<void>((resolve) => (open = resolve));
    return open;
  };
  const notices: string[] = [];
  const undo: NoticeAction[] = [];
  const opened: string[] = [];
  const errors: unknown[] = [];
  const call = (method: string, params: Record<string, unknown> = {}) => {
    calls.push({ method, params });
    switch (method) {
      case 'pages.list':
        return Promise.resolve(structuredClone(stored));
      case 'pages.kept':
        return Promise.resolve([...host.kept]);
      case 'daily.list':
      case 'tasks.listTrash':
        return Promise.resolve([]);
      case 'pages.listTrash':
        return Promise.resolve(structuredClone(trashed));
      case 'pages.untrash': {
        const back = page(GONE, 'Old level', { projectId: LOOM, position: 5 });
        trashed = [];
        stored = [...stored, back];
        return Promise.resolve({ restored: [back] });
      }
      case 'pages.create': {
        const made = page(NEW, '', {
          parentId: params.parentId as string | null,
          projectId: params.projectId as string | null,
          position: 9,
        });
        stored = [...stored, made];
        return host.holdCreate.then(() => made);
      }
      case 'pages.duplicate': {
        const made = page(NEW, 'Game copy', { projectId: LOOM });
        stored.push(made);
        return Promise.resolve({
          page: made,
          undo: { branch: 'x'.repeat(64), tasks: [] },
        });
      }
      case 'pages.createFromTemplate': {
        const made = page(NEW, 'Notes', { position: 9 });
        stored = [...stored, made];
        return host.holdCreate.then(() => ({ page: made }));
      }
      case 'pages.move': {
        const moved = {
          ...stored.find((p) => p.id === params.id)!,
          parentId: params.parentId as string | null,
          // Past the sibling now at `index`; the real host renumbers them.
          position: (params.index as number) + 0.5,
          title: 'Stale title',
        };
        stored = stored.map((p) => (p.id === moved.id ? moved : p));
        return Promise.resolve([moved]);
      }
      case 'pages.archive':
      case 'pages.unarchive': {
        const archiving = method === 'pages.archive';
        const touched = stored
          .filter((p) => p.id === params.id || p.parentId === params.id)
          .map((p) => p.id);
        stored = stored.map((p) =>
          touched.includes(p.id)
            ? {
                ...p,
                archivedAt: archiving ? '2026-12-15T10:00:00.000Z' : null,
              }
            : p,
        );
        return Promise.resolve(
          archiving ? { archived: touched } : { restored: touched },
        );
      }
      case 'pages.undoDuplicate':
      case 'pages.delete': {
        const gone = stored
          .filter((p) => p.id === params.id || p.parentId === params.id)
          .map((p) => p.id);
        stored = stored.filter((p) => !gone.includes(p.id));
        return Promise.resolve({ deleted: gone });
      }
    }
    return Promise.reject(new Error(`unexpected ${method}`));
  };
  const loom = { id: LOOM, name: 'Loom', icon: '🧵' } as Project;
  const shell = {
    api: {
      call,
      copyText: vi.fn(() => Promise.resolve()),
      openPageWindow: vi.fn(() => Promise.resolve()),
      onHostEvent: (listener: (event: unknown) => void) => {
        hostEvents.push(listener);
        return () => {};
      },
      onHostState: () => () => {},
      getHostState: () => new Promise(() => {}),
    },
    commands: createCommandRegistry(() => {}),
    connected: true,
    run: (work: Promise<unknown>) =>
      void work.catch((error: unknown) => errors.push(error)),
    showNotice: (text: string, action?: NoticeAction) => {
      notices.push(text);
      if (action) undo.push(action);
    },
    showError: (error: unknown) => errors.push(error),
    pages: [] as Page[],
    projects: [loom],
    archivedProjects: [],
    selectedProject: undefined as string | undefined,
    current: undefined as
      | { id: string; editor: { storage: object; isDestroyed: boolean } }
      | undefined,
    unsaved: new Set(),
    pendingRenames: new Map<string, string>(),
    focusedId: undefined as string | undefined,
    opening: 0,
    renames: latestAnswer(),
    opens: latestAnswer(),
    dailyNotes: [] as { date: string; pageId: string }[],
    pagesById: new Map(),
    shown: [] as (string | undefined)[],
    openPage(id: string) {
      opened.push(id);
      document.querySelector<HTMLTextAreaElement>('#page-title')!.value =
        stored.find((p) => p.id === id)?.title ?? '';
      // Enough of an editor for the link chips and label to be redrawn.
      shell.current = { id, editor: { storage: {}, isDestroyed: true } };
      return Promise.resolve();
    },
    closePage() {
      shell.current = undefined;
      return Promise.resolve();
    },
    showPages: (id?: string) => shell.shown.push(id),
    saveAll: () => Promise.resolve(true),
    dropSession: () => {},
    loadBacklinks: () => Promise.resolve(),
    loadTasks: () => Promise.resolve(),
    renderDaily: () => {},
    renderPageProject: () => {},
    renderHome: () => {},
  };
  let pagesChanged = 0;
  const starred = new Set<string>();
  const sidebar = createPageSidebar(shell as unknown as Shell, {
    onPagesChanged: () => (pagesChanged += 1),
    onTasksRestored: () => Promise.resolve(),
    favourites: () => ({
      isStarred: (target) => starred.has(target.id),
      toggle: (target) => {
        starred.add(target.id);
        return Promise.resolve();
      },
    }),
  });
  sidebar.setConnected(true);
  const tree = document.querySelector<HTMLElement>('#page-tree')!;
  const item = (id: string) =>
    tree.querySelector<HTMLLIElement>(`li[data-id="${id}"]`)!;
  const titles = () =>
    [...tree.querySelectorAll('li[data-id] .label')].map((l) => l.textContent);
  const key = (id: string, key: string, more: KeyboardEventInit = {}) =>
    item(id).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, ...more }),
    );
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return {
    shell,
    sidebar,
    host,
    starred,
    tree,
    calls,
    notices,
    undo,
    opened,
    errors,
    item,
    titles,
    key,
    settle,
    pagesChanged: () => pagesChanged,
    hostEvent: (event: unknown) => hostEvents.forEach((h) => h(event)),
    slowCreate,
    titleInput: document.querySelector<HTMLTextAreaElement>('#page-title')!,
  };
}

afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.useRealTimers();
});

describe('page sidebar', () => {
  it('lists the pages as a tree and opens the last page used', async () => {
    localStorage.setItem('ariadne:last-page', LEVELS);
    const t = setup();
    await t.sidebar.refresh();
    expect(t.titles()).toEqual([
      'Game',
      'Levels',
      'Bosses',
      'Notes',
      'Recipes',
    ]);
    expect(t.opened).toEqual([LEVELS]);
    expect(t.pagesChanged()).toBeGreaterThan(0);

    const game = t.item(GAME);
    expect(game.getAttribute('role')).toBe('treeitem');
    expect(game.getAttribute('aria-level')).toBe('1');
    expect(game.getAttribute('aria-expanded')).toBe('true');
    expect(game.querySelector('.project-badge')?.textContent).toBe('🧵');
    const levels = t.item(LEVELS);
    expect(levels.getAttribute('aria-level')).toBe('2');
    expect(levels.getAttribute('aria-posinset')).toBe('1');
    expect(levels.getAttribute('aria-setsize')).toBe('2');
    expect(levels.hasAttribute('aria-expanded')).toBe(false);
    expect(t.item(NOTES).querySelector('.badge')?.textContent).toBe('Template');
    expect(t.item(RECIPES).querySelector('.badge')?.textContent).toBe('1 row');
    // Rows have one tab stop, on the open page once the tree is drawn again.
    t.sidebar.renderTree();
    expect(
      [...t.tree.querySelectorAll<HTMLElement>('li[data-id]')].map(
        (li) => li.tabIndex,
      ),
    ).toEqual([-1, 0, -1, -1, -1]);
    expect(t.item(LEVELS).getAttribute('aria-selected')).toBe('true');

    t.item(BOSSES).querySelector<HTMLElement>('.label')!.click();
    await t.settle();
    expect(t.opened.at(-1)).toBe(BOSSES);
    expect(t.shell.shown.at(-1)).toBe(BOSSES);
    expect(t.shell.focusedId).toBe(BOSSES);
  });

  it('shows only the chosen project and says when it has no pages', async () => {
    const t = setup();
    t.shell.selectedProject = LOOM;
    await t.sidebar.refresh();
    expect(t.titles()).toEqual(['Game', 'Levels', 'Bosses']);
    expect(t.item(GAME).querySelector('.project-badge')).toBeNull();
    t.shell.selectedProject = 'other';
    t.shell.current = undefined;
    t.sidebar.renderTree();
    t.sidebar.showEmpty();
    const empty = document.querySelector<HTMLElement>('#empty')!;
    expect(t.titles()).toEqual([]);
    expect(empty.hidden).toBe(false);
    expect(empty.textContent).toBe('No pages yet. Choose “New page” to start.');
  });

  it('moves the tab stop with the arrows and opens with Enter', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.item(GAME).focus();
    t.key(GAME, 'ArrowDown');
    expect(document.activeElement).toBe(t.item(LEVELS));
    expect(t.item(LEVELS).tabIndex).toBe(0);
    expect(t.item(GAME).tabIndex).toBe(-1);
    t.key(LEVELS, 'End');
    expect(document.activeElement).toBe(t.item(RECIPES));
    t.key(RECIPES, 'ArrowUp');
    expect(document.activeElement).toBe(t.item(NOTES));
    t.key(NOTES, 'Home');
    expect(document.activeElement).toBe(t.item(GAME));
    t.key(GAME, 'Enter');
    await t.settle();
    expect(t.opened.at(-1)).toBe(GAME);
  });

  it('counts the body or selection only while Page actions is open', async () => {
    const t = setup();
    await t.sidebar.refresh();
    const doc = new Y.Doc();
    const editor = createPageEditor({
      element: document.createElement('div'),
      doc,
    });
    t.shell.current = { id: GAME, editor };
    const button = document.querySelector<HTMLButtonElement>('#page-actions')!;
    const counts = () => document.querySelector('.page-counts')?.textContent;
    vi.useFakeTimers();
    try {
      button.click();
      expect(counts()).toBe('Page body\n0 words · 0 characters\n0 min read');
      editor.commands.setContent(
        '<h1>One</h1><p>t<strong>wo</strong><br>👋🏽!</p>',
      );
      vi.advanceTimersByTime(250);
      expect(counts()).toBe('Page body\n2 words · 10 characters\n1 min read');
      editor.commands.setTextSelection({ from: 1, to: 2 });
      vi.advanceTimersByTime(150);
      editor.commands.setTextSelection({ from: 1, to: 4 });
      vi.advanceTimersByTime(100);
      expect(counts()).toContain('Page body');
      vi.advanceTimersByTime(150);
      expect(counts()).toBe('Selection\n1 word · 3 characters\n1 min read');
      editor.commands.setTextSelection(1);
      button.click();
      editor.commands.setContent('<p>' + 'word '.repeat(231) + '</p>');
      vi.advanceTimersByTime(300);
      expect(counts()).toContain('Selection');
      button.click();
      expect(counts()).toContain('231 words');
      expect(counts()).toContain('2 min read');
      button.click();
    } finally {
      editor.destroy();
      doc.destroy();
      vi.useRealTimers();
    }
  });

  it('offers the same actions for the open page and a different tree row, restoring focus', async () => {
    const t = setup();
    await t.sidebar.refresh();
    const actions = () => [
      ...document.querySelectorAll<HTMLElement>(
        '.page-action-menu:not([hidden]) [role=menuitem]',
      ),
    ];
    const labels = [
      'RenameF2',
      'Add to favourites',
      'Duplicate',
      'Move to…',
      'Copy link',
      'Open in new window',
      'ArchiveE',
      'Move to trashDel',
    ];
    const header = document.querySelector<HTMLButtonElement>('#page-actions')!;
    header.click();
    expect(actions().map((item) => item.textContent)).toEqual(labels);
    actions()[4]!.click();
    expect(t.shell.api.copyText).toHaveBeenCalledWith('ariadne:page/' + GAME);
    expect(document.activeElement).toBe(header);
    t.item(NOTES).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true }),
    );
    expect(actions().map((item) => item.textContent)).toEqual(labels);
    actions()[4]!.click();
    expect(t.shell.api.copyText).toHaveBeenLastCalledWith(
      'ariadne:page/' + NOTES,
    );
    expect(document.activeElement).toBe(t.item(NOTES));
    t.key(GAME, 'F10', { shiftKey: true });
    actions()[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(document.activeElement).toBe(t.item(GAME));
    expect(t.item(GAME).getAttribute('aria-expanded')).toBe('true');
    const commands = () => t.shell.commands.list().map((c) => c.title);
    expect(commands()).toEqual(
      expect.arrayContaining([
        'Rename page',
        'Add page to favourites',
        'Duplicate page',
        'Move page to…',
        'Open page in new window',
        'Copy page link',
        'Move page to trash',
      ]),
    );
    document.querySelector('main')!.dataset.view = 'tasks';
    expect(commands()).not.toContain('Move page to trash');
  });

  it('opens the duplicate after saving, and one Undo takes back the page and its tasks', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.shell.commands.run('page.duplicate');
    await t.settle();
    expect(t.calls).toContainEqual({
      method: 'pages.duplicate',
      params: { id: GAME },
    });
    expect(t.opened.at(-1)).toBe(NEW);
    t.undo.at(-1)!.run();
    await t.settle();
    expect(t.calls).toContainEqual({
      method: 'pages.undoDuplicate',
      params: { id: NEW, undo: { branch: 'x'.repeat(64), tasks: [] } },
    });
    expect(t.titles()).not.toContain('Game copy');
    t.shell.saveAll = async () => false;
    t.shell.commands.run('page.duplicate');
    await t.settle();
    expect(t.errors).toHaveLength(1);
    expect(t.calls.filter((c) => c.method === 'pages.duplicate')).toHaveLength(
      1,
    );
  });

  it('filters out the branch, searches pages and projects, and restores the original place on Undo', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.shell.commands.run('page.move');
    const input = document.querySelector<HTMLInputElement>('.dialog input')!;
    const search = (query: string) => {
      input.value = query;
      input.dispatchEvent(new Event('input'));
    };
    expect(document.activeElement).toBe(input);
    expect(
      document.querySelector('.page-destinations')!.textContent,
    ).not.toContain('Levels');
    search('game');
    expect(
      document.querySelector('.dialog [role=status]')!.textContent,
    ).toContain('No matching');
    search('noTEs');
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await t.settle();
    expect(t.calls.at(-1)).toMatchObject({
      method: 'pages.move',
      params: { id: GAME, parentId: NOTES },
    });
    t.undo.at(-1)!.run();
    await t.settle();
    expect(t.calls.at(-1)).toMatchObject({
      method: 'pages.move',
      params: { id: GAME, parentId: null, index: 0, projectId: LOOM },
    });
    t.key(NOTES, 'ContextMenu');
    document
      .querySelectorAll<HTMLElement>(
        '.page-action-menu:not([hidden]) [role=menuitem]',
      )[3]!
      .click();
    const field = document.querySelector<HTMLInputElement>('.dialog input')!;
    field.value = 'looM';
    field.dispatchEvent(new Event('input'));
    document
      .querySelector<HTMLElement>('.page-destinations [role=option]')!
      .click();
    expect(t.calls.at(-1)).toMatchObject({
      method: 'pages.move',
      params: { id: NOTES, parentId: null, projectId: LOOM },
    });
  });

  it('rechecks a changed destination and returns focus to the replacement tree row', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.key(NOTES, 'F10', { shiftKey: true });
    document
      .querySelectorAll<HTMLElement>(
        '.page-action-menu:not([hidden]) [role=menuitem]',
      )[3]!
      .click();
    const input = document.querySelector<HTMLInputElement>('.dialog input')!;
    input.value = 'Game';
    input.dispatchEvent(new Event('input'));
    t.shell.pages = t.shell.pages.map((page) =>
      page.id === GAME ? { ...page, projectId: null } : page,
    );
    t.sidebar.renderTree();
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(t.calls.some((c) => c.method === 'pages.move')).toBe(false);
    expect(
      document.querySelector('.dialog [role=status]')!.textContent,
    ).toContain('changed');
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(document.activeElement).toBe(t.item(NOTES));
  });

  it('moves a page with Alt+Shift and the arrows, keeping its title', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.key(LEVELS, 'ArrowDown', { altKey: true, shiftKey: true });
    await t.settle();
    expect(t.calls.at(-1)).toEqual({
      method: 'pages.move',
      params: { id: LEVELS, parentId: GAME, index: 1 },
    });
    expect(t.titles()).toEqual([
      'Game',
      'Bosses',
      'Levels',
      'Notes',
      'Recipes',
    ]);
    expect(t.shell.focusedId).toBe(LEVELS);
    // The first page cannot move up: nothing is sent.
    const sent = t.calls.length;
    t.key(GAME, 'ArrowUp', { altKey: true });
    await t.settle();
    expect(t.calls).toHaveLength(sent);
  });

  it('moves a dropped page to where the marker showed', async () => {
    const t = setup();
    await t.sidebar.refresh();
    const row = (id: string) => t.item(id).querySelector<HTMLElement>('.row')!;
    row(NOTES).getBoundingClientRect = () => new DOMRect(0, 100, 200, 20);
    row(NOTES).dispatchEvent(new Event('dragstart', { bubbles: true }));
    const over = new MouseEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientY: 101,
    });
    row(NOTES).dispatchEvent(over);
    // Onto itself: no marker, no drop allowed.
    expect(over.defaultPrevented).toBe(false);
    row(BOSSES).getBoundingClientRect = () => new DOMRect(0, 60, 200, 20);
    const onBosses = new MouseEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientY: 70,
    });
    row(BOSSES).dispatchEvent(onBosses);
    expect(onBosses.defaultPrevented).toBe(true);
    expect(row(BOSSES).dataset.drop).toBe('inside');
    row(BOSSES).dispatchEvent(
      new MouseEvent('drop', { bubbles: true, cancelable: true, clientY: 61 }),
    );
    await t.settle();
    expect(t.calls.at(-1)).toEqual({
      method: 'pages.move',
      params: { id: NOTES, parentId: GAME, index: 1 },
    });
    expect(t.tree.querySelector('[data-drop]')).toBeNull();
  });

  it('adds pages from the button, the palette, a row and the keyboard', async () => {
    const t = setup();
    await t.sidebar.refresh();
    document.querySelector<HTMLButtonElement>('#new-page')!.click();
    await t.settle();
    expect(t.calls.find((c) => c.method === 'pages.create')?.params).toEqual({
      parentId: null,
      projectId: null,
    });
    expect(t.opened.at(-1)).toBe(NEW);
    expect(document.activeElement).toBe(t.titleInput);
    expect(t.titles().some((title) => title?.startsWith('Untitled'))).toBe(
      true,
    );

    t.shell.commands.run('page.new');
    await t.settle();
    t.key(GAME, '+');
    await t.settle();
    t.item(LEVELS)
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Add a page inside"]',
      )!
      .click();
    await t.settle();
    expect(
      t.calls.filter((c) => c.method === 'pages.create').map((c) => c.params),
    ).toEqual([
      { parentId: null, projectId: null },
      { parentId: null, projectId: null },
      { parentId: GAME, projectId: null },
      { parentId: LEVELS, projectId: null },
    ]);
  });

  it('freezes the open page while a new page is on its way', async () => {
    const t = setup();
    await t.sidebar.refresh();
    await t.shell.openPage(LEVELS);
    const view = document.querySelector<HTMLElement>('#page')!;
    const button = document.querySelector<HTMLButtonElement>('#new-page')!;
    t.titleInput.focus();
    const arrive = t.slowCreate();

    button.click();
    button.click();
    t.shell.commands.run('page.new');
    t.key(GAME, '+');
    await t.settle();
    // Busy at once; the title field takes no input and a second click adds nothing.
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('Creating page…');
    expect(view.inert).toBe(true);
    expect(view.getAttribute('aria-busy')).toBe('true');
    expect(t.calls.filter((c) => c.method === 'pages.create')).toHaveLength(1);

    arrive();
    await t.settle();
    expect(view.inert).toBe(false);
    expect(view.hasAttribute('aria-busy')).toBe(false);
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.textContent).toBe('New page');
    expect(t.opened.at(-1)).toBe(NEW);
    expect(document.activeElement).toBe(t.titleInput);
    expect(t.calls.filter((c) => c.method === 'pages.create')).toHaveLength(1);
  });

  it('freezes the open page while a template page is on its way', async () => {
    const t = setup();
    await t.sidebar.refresh();
    await t.shell.openPage(LEVELS);
    const view = document.querySelector<HTMLElement>('#page')!;
    const arrive = t.slowCreate();
    document.querySelector<HTMLButtonElement>('#new-from-template')!.click();
    [
      ...document.querySelectorAll<HTMLElement>(
        '#template-menu [role="menuitem"]',
      ),
    ]
      .find((c) => c.textContent === 'Notes')!
      .click();
    await t.settle();
    await t.settle();
    expect(view.inert).toBe(true);
    arrive();
    await t.settle();
    expect(view.inert).toBe(false);
    expect(t.opened.at(-1)).toBe(NEW);
  });

  it('makes a page from a template with its title selected', async () => {
    const t = setup();
    await t.sidebar.refresh();
    document.querySelector<HTMLButtonElement>('#new-from-template')!.click();
    const choices = [
      ...document.querySelectorAll<HTMLElement>(
        '#template-menu [role="menuitem"]',
      ),
    ];
    expect(choices.map((c) => c.textContent)).toContain('Notes');
    choices.find((c) => c.textContent === 'Notes')!.click();
    await t.settle();
    await t.settle();
    expect(
      t.calls.find((c) => c.method === 'pages.createFromTemplate'),
    ).toEqual({
      method: 'pages.createFromTemplate',
      params: { template: { kind: 'page', id: NOTES }, projectId: null },
    });
    expect(t.opened.at(-1)).toBe(NEW);
    expect(document.activeElement).toBe(t.titleInput);
    expect([t.titleInput.selectionStart, t.titleInput.selectionEnd]).toEqual([
      0,
      'Notes'.length,
    ]);
  });

  it('moves a page to the trash and focuses the next row', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.item(GAME).focus();
    t.key(GAME, 'Delete');
    await t.settle();
    await t.settle();
    expect(t.titles()).toEqual(['Notes', 'Recipes']);
    expect(t.shell.focusedId).toBe(NOTES);
    t.undo.at(-1)!.run();
    expect(t.calls.at(-1)).toEqual({
      method: 'pages.untrash',
      params: { id: GAME },
    });
    expect(t.notices.at(-1)).toBe(
      'Moved “Game” and its subpages to the trash. Restore it from Trash at the bottom of the sidebar.',
    );
  });

  it('archives a page with its subpages, lists it under Archive and restores it', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.item(GAME).focus();
    t.key(GAME, 'e');
    await t.settle();
    await t.settle();
    expect(t.titles()).toEqual(['Notes', 'Recipes']);
    expect(t.shell.focusedId).toBe(NOTES);
    expect(t.notices.at(-1)).toBe(
      'Archived “Game” and its subpages. Find it under Archive at the bottom of the sidebar.',
    );
    const archive = document.querySelector('#archive')!;
    expect(archive.querySelector('.trash-count')?.textContent).toBe('1');
    // Undo puts it back where it was.
    t.undo.at(-1)!.run();
    await t.settle();
    await t.settle();
    expect(t.titles()).toEqual([
      'Game',
      'Levels',
      'Bosses',
      'Notes',
      'Recipes',
    ]);
    expect(archive.querySelector('.trash-count')?.textContent).toBe('');
  });

  it('applies change events to the tree and reloads after a missed one', async () => {
    const t = setup();
    await t.sidebar.refresh();
    const listed = t.calls.filter((c) => c.method === 'pages.list').length;
    // Changes are gathered for 100 ms, then applied at once.
    vi.useFakeTimers();
    const change = async (c: ListChange<Page>) => {
      t.sidebar.pagesChanged(c);
      await vi.advanceTimersByTimeAsync(100);
    };
    await change({
      version: 1,
      rows: {
        changed: [page(NOTES, 'Ideas', { position: 1, isTemplate: true })],
        removed: [],
      },
      trash: false,
    });
    expect(t.titles()).toEqual([
      'Game',
      'Levels',
      'Bosses',
      'Ideas',
      'Recipes',
    ]);
    // A title still being typed here wins over the stored one.
    t.shell.pendingRenames.set(BOSSES, 'Big bosses');
    await change({
      version: 2,
      rows: { changed: [], removed: [LEVELS] },
      trash: true,
    });
    expect(t.titles()).toEqual(['Game', 'Big bosses', 'Ideas', 'Recipes']);
    expect(t.calls.filter((c) => c.method === 'pages.list')).toHaveLength(
      listed,
    );
    await change({ version: 9, trash: false });
    expect(t.calls.filter((c) => c.method === 'pages.list')).toHaveLength(
      listed + 1,
    );
  });

  it('turns the page buttons off while the host is away', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.sidebar.setConnected(false);
    expect(
      document.querySelector<HTMLButtonElement>('#new-page')!.disabled,
    ).toBe(true);
    expect(
      document.querySelector<HTMLButtonElement>('#new-from-template')!.disabled,
    ).toBe(true);
    t.sidebar.setConnected(true);
    expect(
      document.querySelector<HTMLButtonElement>('#new-page')!.disabled,
    ).toBe(false);
    expect(t.errors).toEqual([]);
  });

  it('says where a restored page went, and lists the trash when tasks change', async () => {
    const t = setup();
    t.shell.selectedProject = 'other';
    await t.sidebar.refresh();
    await t.settle();
    document
      .querySelector<HTMLButtonElement>(
        '#trash button[aria-label="Restore, Old level"]',
      )!
      .click();
    await t.settle();
    await t.settle();
    expect(t.calls).toContainEqual({
      method: 'pages.untrash',
      params: { id: GONE },
    });
    expect(t.notices.at(-1)).toBe(
      'Restored “Old level” to another project. Choose All projects to see it.',
    );
    const listed = () =>
      t.calls.filter((c) => c.method === 'pages.listTrash').length;
    const before = listed();
    t.hostEvent({ event: 'tasks.changed', data: { trash: true } });
    expect(listed()).toBe(before + 1);
    // Tasks changed without the trash: no need to list it.
    t.hostEvent({
      event: 'tasks.changed',
      data: { trash: false, rows: { changed: [], removed: [] } },
    });
    expect(listed()).toBe(before + 1);
  });

  describe('folding', () => {
    const folded = (t: ReturnType<typeof setup>) => t.titles();

    it('folds a page from its chevron, remembers it, and unfolds a page that gets a subpage', async () => {
      const t = setup();
      await t.sidebar.refresh();
      const chevron = () =>
        t.item(GAME).querySelector<HTMLButtonElement>('.row-fold')!;
      expect(chevron().getAttribute('aria-label')).toBe('Fold subpages');
      // Pages without subpages keep the place, with no button.
      expect(t.item(NOTES).querySelector('button.row-fold')).toBeNull();
      expect(t.item(NOTES).querySelector('.row-fold-space')).not.toBeNull();

      chevron().click();
      expect(folded(t)).toEqual(['Game', 'Notes', 'Recipes']);
      expect(t.item(GAME).getAttribute('aria-expanded')).toBe('false');
      expect(chevron().getAttribute('aria-label')).toBe('Unfold subpages');

      // A window opened next starts from the fold, as a relaunch does.
      sessionStorage.clear();
      const again = setup();
      await again.sidebar.refresh();
      expect(folded(again)).toEqual(['Game', 'Notes', 'Recipes']);

      // Add a page inside: it shows, so the parent unfolds.
      again
        .item(GAME)
        .querySelector<HTMLButtonElement>('[aria-label="Add a page inside"]')!
        .click();
      await again.settle();
      expect(again.item(GAME).getAttribute('aria-expanded')).toBe('true');
      expect(folded(again)).toContain('Levels');
    });

    it('folds and unfolds with Left and Right, and moves between parent and child', async () => {
      const t = setup();
      await t.sidebar.refresh();
      t.item(GAME).focus();
      t.key(GAME, 'ArrowLeft');
      expect(folded(t)).toEqual(['Game', 'Notes', 'Recipes']);
      // Folded: Left has nowhere to go, Right unfolds.
      t.key(GAME, 'ArrowLeft');
      expect(folded(t)).toEqual(['Game', 'Notes', 'Recipes']);
      t.key(GAME, 'ArrowRight');
      expect(folded(t)).toEqual([
        'Game',
        'Levels',
        'Bosses',
        'Notes',
        'Recipes',
      ]);
      // Open: Right goes to the first subpage, Left from it to the parent.
      t.key(GAME, 'ArrowRight');
      expect(document.activeElement).toBe(t.item(LEVELS));
      t.key(LEVELS, 'ArrowLeft');
      expect(document.activeElement).toBe(t.item(GAME));
      // A page with no subpages ignores Right.
      t.key(NOTES, 'ArrowRight');
      expect(document.activeElement).toBe(t.item(GAME));
    });

    it('keeps each window its own folds and forgets pages that are gone', async () => {
      const t = setup();
      await t.sidebar.refresh();
      t.key(GAME, 'ArrowLeft');
      expect(
        JSON.parse(sessionStorage.getItem('ariadne:tree-folded')!),
      ).toEqual([GAME]);
      t.shell.pages = t.shell.pages.filter(
        (p) => p.id !== GAME && p.parentId !== GAME,
      );
      t.sidebar.renderTree();
      expect(
        JSON.parse(sessionStorage.getItem('ariadne:tree-folded')!),
      ).toEqual([]);
    });

    it('unfolds the way to a page that is opened', async () => {
      const t = setup();
      await t.sidebar.refresh();
      t.key(GAME, 'ArrowLeft');
      await t.shell.openPage(BOSSES);
      t.sidebar.renderTree();
      expect(t.item(BOSSES)).not.toBeNull();
      expect(t.item(GAME).getAttribute('aria-expanded')).toBe('true');
    });

    it('folds the Pages section and shows it again', async () => {
      const t = setup();
      await t.sidebar.refresh();
      const fold = document.querySelector<HTMLButtonElement>('#pages-fold')!;
      fold.click();
      expect(t.tree.hidden).toBe(true);
      expect(fold.getAttribute('aria-expanded')).toBe('false');
      fold.click();
      expect(t.tree.hidden).toBe(false);
      expect(fold.getAttribute('aria-expanded')).toBe('true');
      document.querySelector<HTMLButtonElement>('#pages-add')!.click();
      await t.settle();
      expect(t.calls.at(-1)?.method).toBe('pages.create');
    });
  });

  it('gives every row an icon: the emoji, or a quiet one for a page and a database', async () => {
    const t = setup();
    t.shell.pages = [];
    await t.sidebar.refresh();
    const mark = (id: string) =>
      t.item(id).querySelector('.page-glyph svg')?.getAttribute('data-icon');
    expect(mark(GAME)).toBe('file');
    expect(mark(RECIPES)).toBe('database');
    t.shell.pages = t.shell.pages.map((p) =>
      p.id === GAME ? { ...p, icon: '🎲' } : p,
    );
    t.sidebar.renderTree();
    expect(t.item(GAME).querySelector('.page-icon')?.textContent).toBe('🎲');
    expect(t.item(GAME).querySelector('.page-glyph')).toBeNull();
  });

  it('leaves the pages the app keeps and the daily notes out of the tree', async () => {
    const t = setup();
    t.host.kept = [NOTES];
    await t.sidebar.refresh();
    expect(t.titles()).toEqual(['Game', 'Levels', 'Bosses', 'Recipes']);
    t.shell.dailyNotes = [{ date: '2026-12-15', pageId: BOSSES }];
    t.sidebar.renderTree();
    expect(t.titles()).toEqual(['Game', 'Levels', 'Recipes']);
  });

  it('opens a row’s menu from its ⋯ button, with Rename, Favourites and Open in new window', async () => {
    const t = setup();
    await t.sidebar.refresh();
    const more = t
      .item(NOTES)
      .querySelector<HTMLButtonElement>('button[aria-label="Page actions"]')!;
    const choose = (label: string) =>
      [
        ...document.querySelectorAll<HTMLElement>(
          '.page-action-menu:not([hidden]) [role=menuitem]',
        ),
      ]
        .find((item) => item.textContent?.startsWith(label))!
        .click();
    more.click();
    choose('Add to favourites');
    await t.settle();
    expect(t.starred.has(NOTES)).toBe(true);
    more.click();
    // Starred now: the menu offers the opposite.
    expect(
      [
        ...document.querySelectorAll(
          '.page-action-menu:not([hidden]) [role=menuitem]',
        ),
      ].map((i) => i.textContent),
    ).toContain('Remove from favourites');
    choose('Open in new window');
    await t.settle();
    expect(t.shell.api.openPageWindow).toHaveBeenCalledWith(NOTES);
    expect(t.errors).toEqual([]);
  });

  it('renames from the keyboard: F2 opens the page with its title selected', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.key(NOTES, 'F2');
    await t.settle();
    expect(t.opened.at(-1)).toBe(NOTES);
    expect(document.activeElement).toBe(t.titleInput);
  });

  it('shows a page moved into a folded page, and moves among shown pages only', async () => {
    sessionStorage.setItem('ariadne:tree-folded', JSON.stringify([NOTES]));
    const t = setup();
    t.host.kept = [NOTES];
    await t.sidebar.refresh();
    t.host.kept = [];
    t.key(RECIPES, 'ArrowRight', { altKey: true, shiftKey: true });
    await t.settle();
    // Notes is hidden as a kept page: it is no neighbour to nest under.
    expect(t.calls.some((c) => c.method === 'pages.move')).toBe(false);
    await t.sidebar.refresh();
    t.key(RECIPES, 'ArrowRight', { altKey: true, shiftKey: true });
    await t.settle();
    expect(t.calls.at(-1)).toMatchObject({
      method: 'pages.move',
      params: { id: RECIPES, parentId: NOTES },
    });
    expect(t.item(NOTES).getAttribute('aria-expanded')).toBe('true');
  });

  it('nests with Alt+Shift+Right in one undo step, and leaves Alt+arrows for Back and Forward', async () => {
    const t = setup();
    await t.sidebar.refresh();
    t.key(BOSSES, 'ArrowUp', { altKey: true });
    await t.settle();
    expect(t.calls.some((c) => c.method === 'pages.move')).toBe(false);
    t.key(RECIPES, 'ArrowRight', { altKey: true, shiftKey: true });
    await t.settle();
    expect(t.calls.at(-1)).toMatchObject({
      method: 'pages.move',
      params: { id: RECIPES, parentId: NOTES },
    });
    expect(t.undo).toHaveLength(1);
  });

  it('shows a line between rows, a wash inside a page, and nothing for a drop that changes nothing', async () => {
    const t = setup();
    await t.sidebar.refresh();
    const row = (id: string) => t.item(id).querySelector<HTMLElement>('.row')!;
    row(LEVELS).dispatchEvent(new Event('dragstart', { bubbles: true }));
    expect(t.item(LEVELS).hasAttribute('data-dragging')).toBe(true);
    row(NOTES).getBoundingClientRect = () => new DOMRect(0, 100, 200, 20);
    const over = (clientY: number) =>
      row(NOTES).dispatchEvent(
        new MouseEvent('dragover', {
          bubbles: true,
          cancelable: true,
          clientY,
        }),
      );
    over(101);
    expect(row(NOTES).dataset.drop).toBe('before');
    over(110);
    expect(row(NOTES).dataset.drop).toBe('inside');
    // Levels is already first in Game: a line above Bosses would not move it.
    row(BOSSES).getBoundingClientRect = () => new DOMRect(0, 60, 200, 20);
    const same = new MouseEvent('dragover', {
      bubbles: true,
      cancelable: true,
      clientY: 61,
    });
    row(BOSSES).dispatchEvent(same);
    expect(same.defaultPrevented).toBe(false);
    // Dropped outside any row, the drag ends from the document.
    document.dispatchEvent(new Event('dragend'));
    expect(t.tree.querySelector('[data-drop],[data-dragging]')).toBeNull();
  });

  it('takes a page dropped on the Pages heading to the top level', async () => {
    const t = setup();
    await t.sidebar.refresh();
    const heading = document.querySelector<HTMLElement>('#pages-head')!;
    t.item(LEVELS)
      .querySelector('.row')!
      .dispatchEvent(new Event('dragstart', { bubbles: true }));
    const over = new MouseEvent('dragover', {
      bubbles: true,
      cancelable: true,
    });
    heading.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(heading.dataset.drop).toBe('inside');
    heading.dispatchEvent(
      new MouseEvent('drop', { bubbles: true, cancelable: true }),
    );
    await t.settle();
    expect(t.calls.at(-1)).toMatchObject({
      method: 'pages.move',
      params: { id: LEVELS, parentId: null },
    });
    expect(heading.dataset.drop).toBeUndefined();
  });

  describe('empty untitled pages', () => {
    const left = (id: string, more = {}) => ({
      id,
      untitled: true,
      empty: true,
      removed: false,
      ...more,
    });

    it('dates an untitled row with when it was made, dimmed', async () => {
      const t = setup();
      t.shell.pages = [];
      await t.sidebar.refresh();
      await t.sidebar.refresh();
      t.shell.pages = [
        ...t.shell.pages,
        page(NEW, '', { createdAt: new Date().toISOString() }),
      ];
      t.sidebar.renderTree();
      const label = t.item(NEW).querySelector('.label')!;
      expect(label.classList.contains('untitled')).toBe(true);
      expect(label.textContent).toMatch(/^Untitled · Just now$/);
      expect(t.item(GAME).querySelector('.label')!.className).toBe('label');
    });

    it('trashes a page made here that is left empty and untitled, with Undo', async () => {
      const t = setup();
      await t.sidebar.refresh();
      document.querySelector<HTMLButtonElement>('#pages-add')!.click();
      await t.settle();
      // The page closed, so it is no longer the open one.
      t.shell.current = undefined;
      t.sidebar.pageLeft(left(NEW));
      await t.settle();
      expect(t.calls.some((c) => c.method === 'pages.delete')).toBe(true);
      expect(t.notices.at(-1)).toMatch(/Removed the empty untitled page/);
      expect(t.undo.at(-1)?.label).toBe('Undo');
    });

    it('keeps a page with a title or text, one an agent made, and one that goes to the trash', async () => {
      const t = setup();
      await t.sidebar.refresh();
      document.querySelector<HTMLButtonElement>('#pages-add')!.click();
      await t.settle();
      t.sidebar.pageLeft(left(NEW, { untitled: false }));
      // Once it held words it is the person's page for good.
      t.sidebar.pageLeft(left(NEW));
      t.sidebar.pageLeft(left(GONE));
      await t.settle();
      expect(t.calls.some((c) => c.method === 'pages.delete')).toBe(false);
    });
  });
});
