// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createSidebarHead, headLabel } from './head.ts';

const project = (name: string, fields: Partial<Project> = {}): Project => ({
  id: name.toLowerCase(),
  name,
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
  ...fields,
});

function setup(selected?: string, connected = true) {
  document.body.innerHTML = `<header>
    <button id="project-menu-button" type="button"><span id="sidebar-tile"></span><span id="sidebar-project"></span></button>
    <div id="project-menu" class="menu" hidden></div>
    <button id="open-search" type="button"></button>
    <button id="new-page" type="button"></button></header>`;
  const orchid = project('Orchid', { icon: '🌸' });
  const garden = project('Garden');
  const old = project('Old', { archivedAt: '2026-12-01T00:00:00.000Z' });
  const shell = {
    projects: [orchid, garden],
    archivedProjects: [old],
    selectedProject: selected,
    connected,
  };
  const options = {
    switchProject: vi.fn(),
    openSettings: vi.fn(),
    editSidebar: vi.fn(),
    setArchived: vi.fn(),
  };
  const head = createSidebarHead({ shell, ...options });
  head.render();
  const open = () => {
    document.querySelector<HTMLButtonElement>('#project-menu-button')!.click();
    return [
      ...document.querySelectorAll<HTMLElement>(
        '#project-menu [role^="menuitem"]',
      ),
    ];
  };
  return { shell, options, head, open, orchid, garden, old };
}

describe('headLabel', () => {
  it('names the project, marks an archived one, and says All projects for none', () => {
    expect(headLabel(undefined)).toBe('All projects');
    expect(headLabel(project('Orchid', { icon: '🌸' }))).toBe('Orchid');
    expect(
      headLabel(project('Old', { archivedAt: '2026-12-01T00:00:00.000Z' })),
    ).toBe('Old (archived)');
  });
});

describe('the sidebar head', () => {
  it('shows the project’s tile and name, and names the button for screen readers', () => {
    setup('orchid');
    expect(document.querySelector('#sidebar-project')?.textContent).toBe(
      'Orchid',
    );
    expect(document.querySelector('#sidebar-tile')?.textContent).toBe('🌸');
    expect(
      document
        .querySelector('#project-menu-button')
        ?.getAttribute('aria-label'),
    ).toBe('Orchid, project menu');
  });

  it('shows All projects with the grid when none is chosen', () => {
    setup();
    expect(document.querySelector('#sidebar-project')?.textContent).toBe(
      'All projects',
    );
    expect(
      document
        .querySelector('#sidebar-tile .icon-glyph')
        ?.getAttribute('data-icon'),
    ).toBe('grid');
  });

  it('names Search for the project it keeps to, or everything under All projects', () => {
    const t = setup('orchid');
    const search = document.querySelector<HTMLButtonElement>('#open-search')!;
    expect(search.getAttribute('aria-label')).toBe('Search Orchid');
    expect(search.title).toBe('Search Orchid (Ctrl Shift F)');
    t.shell.selectedProject = undefined;
    t.head.render();
    expect(search.getAttribute('aria-label')).toBe('Search everything');
    expect(search.title).toBe('Search everything (Ctrl K)');
  });

  it('turns Search and New page into named icon buttons with their keys', () => {
    setup();
    const search = document.querySelector<HTMLButtonElement>('#open-search')!;
    expect(search.querySelector('[data-icon="search"]')).not.toBeNull();
    const add = document.querySelector<HTMLButtonElement>('#new-page')!;
    expect(add.getAttribute('aria-label')).toBe('New page');
    expect(add.title).toBe('New page (Ctrl N)');
  });

  it('lists the projects with the chosen one checked, then settings, Edit sidebar and Archive', () => {
    const t = setup('orchid');
    const items = t.open();
    expect(items.map((item) => item.textContent)).toEqual([
      'All projects',
      'Orchid',
      'Garden',
      'Project settings',
      'Edit sidebar',
      'Archive project',
    ]);
    expect(items.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
      null,
      null,
      null,
    ]);
  });

  it('switches project, opens settings and the Sidebar group, and archives', () => {
    const t = setup('orchid');
    t.open()[2]!.click();
    expect(t.options.switchProject).toHaveBeenCalledWith('garden');
    t.open()[0]!.click();
    expect(t.options.switchProject).toHaveBeenCalledWith(undefined);
    t.open()[3]!.click();
    expect(t.options.openSettings).toHaveBeenCalledWith(t.orchid, 'name');
    t.open()[4]!.click();
    expect(t.options.editSidebar).toHaveBeenCalledOnce();
    t.open()[5]!.click();
    expect(t.options.setArchived).toHaveBeenCalledWith(t.orchid, true);
  });

  it('offers Restore for an archived project, still chosen to read its pages', () => {
    const t = setup('old');
    expect(t.open().at(-1)?.textContent).toBe('Restore project');
    t.open().at(-1)!.click();
    expect(t.options.setArchived).toHaveBeenCalledWith(t.old, false);
  });

  it('offers only switching with none chosen, or while the host is away', () => {
    expect(
      setup()
        .open()
        .map((item) => item.textContent),
    ).toEqual(['All projects', 'Orchid', 'Garden']);
    expect(
      setup('orchid', false)
        .open()
        .map((item) => item.textContent),
    ).toEqual(['All projects', 'Orchid', 'Garden']);
  });

  it('closes on Escape and keeps the keyboard on the name', () => {
    const t = setup('orchid');
    const button = document.querySelector<HTMLButtonElement>(
      '#project-menu-button',
    )!;
    t.open()[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(document.querySelector<HTMLElement>('#project-menu')!.hidden).toBe(
      true,
    );
    expect(document.activeElement).toBe(button);
  });
});
