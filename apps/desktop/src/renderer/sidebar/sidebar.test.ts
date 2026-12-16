// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createCommandRegistry } from '../commands/registry.ts';
import { createSidebar } from './sidebar.ts';

const orchid: Project = {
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
};

function setup() {
  document.body.innerHTML = `
    <button id="project-menu-button"><span id="sidebar-tile"></span><span id="sidebar-project"></span></button>
    <div id="project-menu"></div><button id="open-search"></button><button id="new-page"></button>
    <div id="tool-bar"><button id="open-tasks"><span class="nav-label">Tasks</span></button>
    <button id="open-today"><span class="nav-label">Today</span></button></div>
    <div id="tool-more" hidden></div><p id="tool-bar-status"></p>
    <aside id="sidebar"><div id="sidebar-parts"><div data-part="favourites"></div><div data-part="pages"></div></div>
    <div id="sidebar-edit" hidden></div><details id="trash"></details>
    <div id="sidebar-resizer"></div></aside>`;
  const answers: ((project: Project) => void)[] = [];
  const failures: ((error: Error) => void)[] = [];
  const calls: unknown[] = [];
  const taken: Project[] = [];
  let list = [orchid];
  const shell = {
    get projects() {
      return list;
    },
    // A project shown by the sidebar itself lands here.
    set projects(next: Project[]) {
      list = next;
      taken.push(...next);
    },
    archivedProjects: [],
    pagesById: new Map(),
    pages: [],
    showNotice: vi.fn(),
    showError: vi.fn(),
    selectedProject: 'orchid',
    connected: true,
    commands: createCommandRegistry(() => {}),
    run: vi.fn((work: Promise<unknown>) => void work.catch(() => {})),
    api: {
      onHostEvent: vi.fn(),
      onHostState: vi.fn(),
      getHostState: vi.fn(() => new Promise(() => {})),
      call: vi.fn((method: string, params: unknown) => {
        calls.push([method, params]);
        return new Promise<Project>((resolve, reject) => {
          answers.push(resolve);
          failures.push(reject);
        });
      }),
    },
  };
  const holder: { sidebar?: ReturnType<typeof createSidebar> } = {};
  const options = {
    switchProject: vi.fn(),
    openSettings: vi.fn(),
    setArchived: vi.fn(),
    drop: vi.fn(),
    showSavedView: vi.fn(),
    runs: { start: vi.fn(), open: vi.fn(), showState: vi.fn() },
    ask: vi.fn(() => true),
    take: vi.fn((project: Project) => {
      taken.push(project);
      shell.projects = [project];
      // As the window does: a project taken draws the sidebar again.
      holder.sidebar?.render();
    }),
  };
  const sidebar = createSidebar(shell as never, options);
  holder.sidebar = sidebar;
  sidebar.render();
  return { shell, options, calls, answers, failures, taken };
}

const press = (id: string, init: KeyboardEventInit) =>
  document
    .getElementById(id)!
    .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));

describe('the sidebar', () => {
  it('shows a moved view at once and asks the host to keep it', async () => {
    const t = setup();
    document.getElementById('open-today')!.focus();
    press('open-today', { key: 'ArrowLeft', altKey: true });
    expect(t.taken[0]?.sidebar?.views.slice(0, 2)).toEqual(['today', 'tasks']);
    expect(t.calls).toEqual([
      [
        'projects.update',
        {
          id: 'orchid',
          sidebar: {
            views: ['today', 'tasks', 'shared-files', 'memory', 'instructions'],
          },
        },
      ],
    ]);
  });

  it('shows only the last answer when saves overlap', () => {
    const t = setup();
    press('open-today', { key: 'ArrowLeft', altKey: true });
    // Moved again before the first answer comes back.
    press('open-tasks', { key: 'ArrowLeft', altKey: true });
    const first = {
      ...orchid,
      sidebar: { views: ['today', 'tasks'], tiles: false },
    };
    const second = {
      ...orchid,
      sidebar: { views: ['tasks', 'today'], tiles: false },
    };
    const before = t.taken.length;
    t.answers[0]!(first);
    return Promise.resolve()
      .then(() => {
        expect(t.taken.length).toBe(before);
        t.answers[1]!(second);
        return Promise.resolve();
      })
      .then(() => new Promise((resolve) => setTimeout(resolve)))
      .then(() => expect(t.taken.at(-1)).toBe(second));
  });

  it('puts the order back when the host refuses', async () => {
    const t = setup();
    press('open-today', { key: 'ArrowLeft', altKey: true });
    t.failures[0]!(new Error('No'));
    await new Promise((resolve) => setTimeout(resolve));
    // Taken: the move, then the project as it was.
    expect(t.taken.at(-1)?.sidebar).toBeUndefined();
    expect(t.taken.at(-1)?.id).toBe('orchid');
  });

  it('adds Edit sidebar to Ctrl+K, for a chosen project', () => {
    const t = setup();
    const command = t.shell.commands
      .list()
      .find((each: { id: string }) => each.id === 'sidebar.edit');
    expect(command?.title).toBe('Edit sidebar');
    t.shell.commands.run('sidebar.edit');
    expect(document.getElementById('sidebar-edit')?.hidden).toBe(false);
    expect(document.getElementById('sidebar-parts')?.hidden).toBe(true);
  });

  it('toggles the words under the icons from Ctrl+K', () => {
    const t = setup();
    t.shell.commands.run('sidebar.tiles');
    expect(t.calls).toEqual([
      ['projects.update', { id: 'orchid', sidebar: { tiles: true } }],
    ]);
  });

  it('leaves Alt+arrow to Back and Forward at the end of the bar', () => {
    setup();
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    document.getElementById('open-tasks')!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});
