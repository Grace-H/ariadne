// @vitest-environment happy-dom
import {
  partsForKind,
  type Project,
  type SidebarPart,
  type SidebarSettings,
} from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createSidebarEdit } from './edit-mode.ts';

const PAGE_ID = '5b0f7d2e-6a41-4d6c-9d51-2b6f3b1f0a11';

const project = (parts: readonly SidebarPart[]): Project => ({
  id: 'orchid',
  name: 'Orchid',
  icon: '',
  color: null,
  pinned: false,
  position: 0,
  folders: [],
  ai: null,
  identityId: null,
  cloudRuns: false,
  codexCloudRuns: false,
  archivedAt: null,
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
  sidebar: { views: [], tiles: false, parts: [...parts] },
});

function setup(parts: readonly SidebarPart[] = partsForKind('software')) {
  document.body.innerHTML = `<button id="project-menu-button"></button>
    <aside id="sidebar"><div id="sidebar-parts"></div><div id="sidebar-edit" hidden></div></aside>`;
  const shell = {
    projects: [project(parts)],
    archivedProjects: [] as Project[],
    selectedProject: 'orchid' as string | undefined,
    connected: true,
    pages: [] as never[],
    showNotice: vi.fn(),
    showError: vi.fn(),
    run: vi.fn((work: Promise<unknown>) => void work.catch(() => {})),
    api: { call: vi.fn(() => Promise.resolve([])) },
  };
  const saved: Partial<SidebarSettings>[] = [];
  const save = vi.fn((p: Project, changes: Partial<SidebarSettings>) => {
    saved.push(changes);
    shell.projects = [
      { ...p, sidebar: { ...(p.sidebar as SidebarSettings), ...changes } },
    ];
    edit.render();
  });
  const openSettings = vi.fn();
  const edit = createSidebarEdit({
    shell: shell as never,
    save,
    openSettings,
  });
  return { shell, saved, save, edit, openSettings };
}

const names = () =>
  [...document.querySelectorAll('.edit-part .edit-name')].map(
    (n) => n.textContent,
  );
const click = (selector: string, at = 0) =>
  document.querySelectorAll<HTMLElement>(selector)[at]!.click();

describe('the sidebar edit mode', () => {
  it('lists every part with a switch, and swaps the parts for the list', () => {
    const t = setup();
    t.edit.start();
    expect(names()).toEqual(['Agents', 'Code', 'Favourites', 'Pages']);
    expect(document.getElementById('sidebar-edit')?.hidden).toBe(false);
    expect(document.getElementById('sidebar-parts')?.hidden).toBe(true);
    expect(
      document
        .querySelector('.edit-part .edit-switch')
        ?.getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('hides a part and shows it again, each with an Undo that puts it back', () => {
    const t = setup();
    t.edit.start();
    click('.edit-part .edit-switch', 1);
    const hidden = t.saved[0]?.parts?.find((p) => p.id === 'code');
    expect(hidden?.hidden).toBe(true);
    expect(
      document.querySelectorAll('.edit-part')[1]?.getAttribute('data-hidden'),
    ).toBe('true');
    const notice = t.shell.showNotice.mock.calls[0]!;
    expect(notice[0]).toBe('Hide Code in the sidebar.');
    notice[1].run();
    expect(t.saved[1]?.parts?.find((p) => p.id === 'code')?.hidden).toBe(false);
  });

  it('moves a part with Alt and the arrow keys, keeping the keyboard on its grip', async () => {
    const t = setup();
    t.edit.start();
    const grip = document.querySelectorAll<HTMLElement>('.edit-grip')[0]!;
    grip.focus();
    grip.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        altKey: true,
        bubbles: true,
      }),
    );
    expect(names()).toEqual(['Code', 'Agents', 'Favourites', 'Pages']);
    await Promise.resolve();
    expect(document.activeElement?.getAttribute('data-focus-key')).toBe(
      'grip:agents',
    );
  });

  it('drags a part to a new place', () => {
    const t = setup();
    t.edit.start();
    const rows = document.querySelectorAll<HTMLElement>('.edit-part');
    const grip = rows[3]!.querySelector('.edit-grip')!;
    grip.dispatchEvent(new Event('pointerdown'));
    rows[3]!.dispatchEvent(new Event('dragstart', { bubbles: true }));
    rows[0]!.dispatchEvent(new Event('dragover', { cancelable: true }));
    rows[0]!.dispatchEvent(new Event('drop', { cancelable: true }));
    expect(names()).toEqual(['Pages', 'Agents', 'Code', 'Favourites']);
    expect(t.saved[0]?.parts?.map((p) => p.id)).toEqual([
      'pages',
      'agents',
      'code',
      'favourites',
    ]);
  });

  it('removes a part and adds it back from Add to sidebar', async () => {
    const t = setup();
    t.edit.start();
    click('.edit-remove', 1);
    expect(names()).toEqual(['Agents', 'Favourites', 'Pages']);
    click('.edit-add');
    const items = [
      ...document.querySelectorAll<HTMLElement>(
        '#sidebar-add-menu [role^="menuitem"]',
      ),
    ];
    expect(items.map((i) => i.textContent)).toEqual([
      'Agents (added)',
      'Code',
      'Favourites (added)',
      'Pages (added)',
      'Page…',
      'Database…',
      'Task view…',
      'Link…',
      'Search…',
    ]);
    items[1]!.click();
    await vi.waitFor(() => expect(names()).toContain('Code'));
  });

  it('adds a link from its question', async () => {
    const t = setup();
    t.edit.start();
    click('.edit-add');
    [
      ...document.querySelectorAll<HTMLElement>(
        '#sidebar-add-menu [role^="menuitem"]',
      ),
    ]
      .find((i) => i.textContent === 'Link…')!
      .click();
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')).not.toBeNull(),
    );
    const [title, address] = document.querySelectorAll<HTMLInputElement>(
      '[role="dialog"] input',
    );
    title!.value = 'Docs';
    address!.value = 'https://example.com/docs';
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((b) => b.textContent === 'Add')!
      .click();
    await vi.waitFor(() => expect(t.saved).toHaveLength(1));
    expect(t.saved[0]?.parts?.at(-1)).toMatchObject({
      type: 'link',
      title: 'Docs',
      url: 'https://example.com/docs',
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('tells a link without an address what is wrong and adds nothing', async () => {
    const t = setup();
    t.edit.start();
    click('.edit-add');
    [
      ...document.querySelectorAll<HTMLElement>(
        '#sidebar-add-menu [role^="menuitem"]',
      ),
    ]
      .find((i) => i.textContent === 'Link…')!
      .click();
    await vi.waitFor(() =>
      expect(document.querySelector('[role="dialog"]')).not.toBeNull(),
    );
    [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((b) => b.textContent === 'Add')!
      .click();
    expect(document.querySelector('.field-problem')?.textContent).toContain(
      'web address',
    );
    expect(t.saved).toHaveLength(0);
  });

  it('starts again from a kind', () => {
    const t = setup();
    t.edit.start();
    click('.edit-reset');
    const items = [
      ...document.querySelectorAll<HTMLElement>(
        '#sidebar-reset-menu [role^="menuitem"]',
      ),
    ];
    items.find((i) => i.textContent === 'Empty')!.click();
    expect(names()).toEqual(['Pages']);
  });

  it('switches the words under the tool bar icons, with an Undo', () => {
    const t = setup();
    t.edit.start();
    click('.edit-bar .edit-switch');
    expect(t.saved[0]).toEqual({ tiles: true });
    expect(t.shell.showNotice.mock.calls[0]?.[1].label).toBe('Undo');
  });

  it('undoes the last change with Ctrl+Z', () => {
    const t = setup();
    t.edit.start();
    click('.edit-remove', 0);
    expect(names()[0]).toBe('Code');
    document.querySelector<HTMLElement>('.edit-grip')!.focus();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }),
    );
    expect(names()[0]).toBe('Agents');
  });

  it('leaves with Done and Esc, and gives the keyboard back to the project menu', () => {
    const t = setup();
    t.edit.start();
    click('.edit-done');
    expect(t.edit.editing).toBe(false);
    expect(document.getElementById('sidebar-parts')?.hidden).toBe(false);
    expect(document.activeElement?.id).toBe('project-menu-button');
    t.edit.start();
    document.querySelector<HTMLElement>('.edit-grip')!.focus();
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(t.edit.editing).toBe(false);
  });

  it('ends when another project is chosen, and follows a change from elsewhere', () => {
    const t = setup();
    t.edit.start();
    t.shell.projects = [project(partsForKind('empty'))];
    t.edit.render();
    expect(names()).toEqual(['Pages']);
    t.shell.selectedProject = undefined;
    t.edit.render();
    expect(t.edit.editing).toBe(false);
  });

  it('shows a pinned page by its title and says when it is gone', () => {
    const t = setup([
      { id: 'pages', type: 'pages', hidden: false },
      { id: 'page-rules', type: 'page', hidden: false, pageId: PAGE_ID },
    ]);
    t.edit.start();
    expect(names()[1]).toBe('Page not found');
  });

  it('does not start without a project or while the host is away', () => {
    const t = setup();
    t.shell.connected = false;
    t.edit.start();
    expect(t.edit.editing).toBe(false);
  });

  it('refuses an Undo when something else changed the sidebar since', () => {
    const t = setup();
    t.edit.start();
    click('.edit-remove', 0);
    const undo = t.shell.showNotice.mock.calls[0]![1];
    // Another window removes Code meanwhile.
    t.shell.projects = [project(partsForKind('software').slice(2))];
    t.edit.render();
    const saves = t.saved.length;
    undo.run();
    expect(t.saved).toHaveLength(saves);
    expect(t.shell.showNotice.mock.calls.at(-1)![0]).toContain('changed since');
  });
});
