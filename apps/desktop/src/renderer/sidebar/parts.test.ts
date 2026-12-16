// @vitest-environment happy-dom
import {
  partsForKind,
  type Page,
  type Project,
  type SavedView,
  type SidebarPart,
} from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createSidebarParts, shownParts } from './parts.ts';

const PAGE_ID = '5b0f7d2e-6a41-4d6c-9d51-2b6f3b1f0a11';
const VIEW_ID = '7c1a8e30-2f4b-4c52-8e0a-9d3b6c5a1e22';

const project = (parts: readonly SidebarPart[] | undefined): Project => ({
  id: 'orchid',
  name: 'Orchid',
  icon: '',
  color: null,
  pinned: false,
  position: 0,
  folders: [{ path: '/work/orchid', missing: false }],
  ai: null,
  identityId: null,
  cloudRuns: false,
  codexCloudRuns: false,
  archivedAt: null,
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
  ...(parts ? { sidebar: { views: [], tiles: false, parts: [...parts] } } : {}),
});

const page = (title: string, icon = ''): Page =>
  ({ id: PAGE_ID, title, icon, isDatabase: false }) as Page;

function setup(parts: readonly SidebarPart[] | undefined) {
  document.body.innerHTML = `<div id="root"><div data-part="favourites">Fav</div><div data-part="pages">Pages</div></div>`;
  const root = document.getElementById('root')!;
  const shell = {
    projects: [project(parts)],
    archivedProjects: [] as Project[],
    selectedProject: 'orchid' as string | undefined,
    pagesById: new Map<string, Page>(),
    run: vi.fn((work: Promise<unknown>) => void work.catch(() => {})),
  };
  const views: SavedView[] = [];
  const workspace = {
    projectId: 'orchid',
    git: true,
    folders: [
      {
        state: 'repository',
        path: '/work/orchid',
        root: '/work/orchid',
        branch: 'main',
      },
    ],
  };
  const api = {
    call: vi.fn((method: string) =>
      Promise.resolve(method === 'projects.workspace' ? workspace : views),
    ),
    onHostEvent: vi.fn(),
  };
  const actions = {
    openRuns: vi.fn(),
    openPage: vi.fn(),
    openSavedView: vi.fn(),
    openLink: vi.fn(),
    openFolders: vi.fn(),
    openFolder: vi.fn(),
    copyPath: vi.fn(),
  };
  const sidebar = createSidebarParts({
    shell: shell,
    api: api as never,
    root,
    actions,
  });
  sidebar.render();
  const order = () =>
    [...root.children]
      .filter((child) => !(child as HTMLElement).hidden)
      .map((child) => (child as HTMLElement).dataset['part'] ?? 'unknown');
  return { root, shell, sidebar, actions, order, api, views };
}

describe('the sidebar parts', () => {
  it('shows Favourites and Pages for a project with no parts set, and for all projects', () => {
    const { order, shell, sidebar } = setup(undefined);
    expect(order()).toEqual(['favourites', 'pages']);
    shell.selectedProject = undefined;
    sidebar.render();
    expect(order()).toEqual(['favourites', 'pages']);
    expect(shownParts(undefined).map((p) => p.type)).toEqual([
      'favourites',
      'pages',
    ]);
  });

  it('draws a software project’s parts in their order, and keeps the window’s own sections', () => {
    const { order, root } = setup(partsForKind('software'));
    expect(order()).toEqual(['agents', 'code', 'favourites', 'pages']);
    // The same elements moved: nothing about the tree was rebuilt.
    expect(root.querySelector('[data-part="pages"]')?.textContent).toBe(
      'Pages',
    );
    expect(root.querySelector('[data-part="code"]')?.textContent).toContain(
      'orchid',
    );
  });

  it('hides a part and keeps its place for when it comes back', () => {
    const parts = partsForKind('software');
    const { order, shell, sidebar } = setup(parts);
    shell.projects = [
      project(parts.map((p) => ({ ...p, hidden: p.type === 'favourites' }))),
    ];
    sidebar.render();
    expect(order()).toEqual(['agents', 'code', 'pages']);
    shell.projects = [project(parts)];
    sidebar.render();
    expect(order()).toEqual(['agents', 'code', 'favourites', 'pages']);
  });

  it('puts Pages first for a writing project without redrawing the others', () => {
    const { order, shell, sidebar, root } = setup(partsForKind('software'));
    const code = root.querySelector('[data-part="code"]');
    shell.projects = [project(partsForKind('writing'))];
    sidebar.render();
    expect(order()).toEqual(['pages', 'favourites']);
    expect(root.querySelector('[data-part="code"]')).toBeNull();
    shell.projects = [project(partsForKind('software'))];
    sidebar.render();
    expect(root.querySelector('[data-part="code"]')).not.toBe(code);
  });

  it('opens Agent runs and the folders from their rows', () => {
    const { root, actions } = setup(partsForKind('software'));
    root
      .querySelector<HTMLButtonElement>('[data-part="agents"] button')!
      .click();
    expect(actions.openRuns).toHaveBeenCalledOnce();
  });

  it('lists each repository with its branch, shows the folder and copies its path', async () => {
    const { root, actions, shell } = setup(partsForKind('software'));
    await vi.waitFor(() =>
      expect(root.querySelector('.part-note')?.textContent).toBe('main'),
    );
    const code = root.querySelector<HTMLElement>('[data-part="code"]')!;
    expect(code.textContent).toContain('orchid');
    code.querySelector<HTMLButtonElement>('.part-row')!.click();
    expect(actions.openFolder).toHaveBeenCalledWith('/work/orchid');
    code.querySelector<HTMLButtonElement>('.part-action')!.click();
    expect(actions.copyPath).toHaveBeenCalledWith('/work/orchid');
    expect(shell.projects).toHaveLength(1);
  });

  it('offers to link a folder when a code project has none', () => {
    const { root, actions, shell, sidebar } = setup(partsForKind('software'));
    shell.projects = [{ ...shell.projects[0]!, folders: [] }];
    sidebar.render();
    root.querySelector<HTMLButtonElement>('[data-part="code"] button')!.click();
    expect(actions.openFolders).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'orchid' }),
    );
  });

  it('shows a pinned page by its title, follows renames, and says when it is gone', () => {
    const parts: SidebarPart[] = [
      { id: 'pages', type: 'pages', hidden: false },
      { id: 'page-rules', type: 'page', hidden: false, pageId: PAGE_ID },
    ];
    const { root, shell, sidebar, actions } = setup(parts);
    expect(root.querySelector('[data-part-id="page-rules"]')?.textContent).toBe(
      'Page not found',
    );
    shell.pagesById.set(PAGE_ID, page('Rulebook'));
    sidebar.render();
    const row = root.querySelector<HTMLButtonElement>(
      '[data-part-id="page-rules"] button',
    )!;
    expect(row.textContent).toBe('Rulebook');
    row.click();
    expect(actions.openPage).toHaveBeenCalledWith(PAGE_ID);
    shell.pagesById.set(PAGE_ID, page('Rules v2', '📖'));
    sidebar.render();
    expect(
      root.querySelector('[data-part-id="page-rules"]')?.textContent,
    ).toContain('Rules v2');
    expect(root.querySelector('.part-emoji')?.textContent).toBe('📖');
  });

  it('draws a link and opens it, and a saved task view once the views load', async () => {
    const parts: SidebarPart[] = [
      { id: 'pages', type: 'pages', hidden: false },
      {
        id: 'link',
        type: 'link',
        hidden: false,
        url: 'https://example.org/docs',
        title: 'Docs',
      },
      { id: 'view-a', type: 'tasks', hidden: false, savedViewId: VIEW_ID },
    ];
    const { root, actions, views, api } = setup(parts);
    root.querySelector<HTMLButtonElement>('[data-part="link"] button')!.click();
    expect(actions.openLink).toHaveBeenCalledWith('https://example.org/docs');
    // Not drawn while the views load, and asked for once.
    expect(root.querySelector('[data-part="tasks"]')).toBeNull();
    views.push({ id: VIEW_ID, name: 'This week' } as SavedView);
    await vi.waitFor(() =>
      expect(root.querySelector('[data-part="tasks"]')?.textContent).toBe(
        'This week',
      ),
    );
    expect(api.call).toHaveBeenCalledTimes(1);
    root
      .querySelector<HTMLButtonElement>('[data-part="tasks"] button')!
      .click();
    expect(actions.openSavedView).toHaveBeenCalledWith(VIEW_ID);
  });

  it('keeps the keyboard on a row whose part is drawn again', () => {
    const parts: SidebarPart[] = [
      { id: 'pages', type: 'pages', hidden: false },
      { id: 'page-rules', type: 'page', hidden: false, pageId: PAGE_ID },
    ];
    const { root, shell, sidebar } = setup(parts);
    shell.pagesById.set(PAGE_ID, page('Rulebook'));
    sidebar.render();
    root.querySelector<HTMLButtonElement>('[data-part-id] button')!.focus();
    shell.pagesById.set(PAGE_ID, page('Rulebook 2'));
    sidebar.render();
    expect(document.activeElement?.textContent).toBe('Rulebook 2');
  });
});
