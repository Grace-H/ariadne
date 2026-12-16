// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createCountBadge } from '../count-badge.ts';
import { VIEW_DRAG_TYPE } from './tool-bar-dom.ts';
import { createToolBar } from './tool-bar.ts';

const project = (sidebar?: Project['sidebar']): Project => ({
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
  ...(sidebar ? { sidebar } : {}),
  archivedAt: null,
  createdAt: '2026-12-16T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
});

/** The rows other modules make, as the window's HTML and views leave them. */
const ROWS = [
  ['open-project-home', 'Project home', ''],
  ['open-tasks', 'Tasks', ''],
  ['open-today', 'Today', 'Ctrl D'],
  ['open-upcoming', 'Upcoming', 'Ctrl Shift D'],
  ['open-runs', 'Agent runs', ''],
  ['open-chat', 'Assistant', 'Ctrl J'],
] as const;

function setup(chosen: Project | null = project()) {
  document.body.innerHTML = `<aside id="sidebar">
    <div id="tool-bar" role="toolbar">${ROWS.map(
      ([id, label, key]) =>
        `<button id="${id}" class="nav-row" type="button"><span class="nav-label">${label}</span>${key ? `<kbd>${key}</kbd>` : ''}</button>`,
    ).join('')}</div>
    <div id="tool-more" hidden></div><p id="tool-status"></p></aside>`;
  const state: { project: Project | undefined } = {
    project: chosen ?? undefined,
  };
  const saveOrder = vi.fn();
  const openOwn = vi.fn();
  const root = document.querySelector<HTMLElement>('#tool-bar')!;
  const menu = document.querySelector<HTMLElement>('#tool-more')!;
  const bar = createToolBar({
    root,
    menu,
    status: document.querySelector('#tool-status')!,
    project: () => state.project,
    saveOrder,
    openOwn,
  });
  bar.render();
  const ids = (parent: HTMLElement) =>
    [...parent.children]
      .filter((child) => !(child as HTMLElement).hidden)
      .map(
        (child) =>
          (child as HTMLElement).dataset['tool'] ?? (child as HTMLElement).id,
      );
  const key = (target: Element, init: KeyboardEventInit) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  return { state, bar, root, menu, saveOrder, openOwn, ids, key };
}

describe('the tool bar', () => {
  it('puts seven views on the bar and the rest behind ⋯', () => {
    const t = setup();
    expect(t.ids(t.root)).toEqual([
      'project-home',
      'tasks',
      'today',
      'upcoming',
      'runs',
      'chat',
      'shared-files',
      'open-tool-more',
    ]);
    expect(t.ids(t.menu)).toEqual(['memory', 'instructions']);
    expect(t.root.dataset['tiles']).toBe('false');
  });

  it('leaves out the views a project has and no ⋯ without one', () => {
    const t = setup(null);
    expect(t.ids(t.root)).toEqual([
      'tasks',
      'today',
      'upcoming',
      'runs',
      'chat',
    ]);
    expect(document.querySelector('#open-tool-more')).toBeNull();
    expect(t.root.querySelector<HTMLElement>('#open-memory')?.hidden).toBe(
      true,
    );
    // Back to a project: they return, and nothing is lost.
    t.state.project = project();
    t.bar.render();
    expect(t.ids(t.root)).toContain('project-home');
  });

  it('follows the saved order and tiles, and skips views it does not know', () => {
    const t = setup(
      project({ views: ['runs', 'nope', 'chat', 'tasks'], tiles: true }),
    );
    expect(t.ids(t.root).slice(0, 4)).toEqual([
      'runs',
      'chat',
      'tasks',
      'project-home',
    ]);
    expect(t.root.dataset['tiles']).toBe('true');
  });

  it('names each button by what it opens and its key, for the tooltip', () => {
    setup();
    const title = (id: string) => document.getElementById(id)!.title;
    expect(title('open-today')).toBe('Today (Ctrl D)');
    expect(title('open-tasks')).toBe('Tasks');
    expect(title('open-memory')).toBe('Memory');
  });

  it('opens the views that are parts of the project from their commands', () => {
    const t = setup();
    document.querySelector<HTMLButtonElement>('#open-shared-files')!.click();
    expect(t.openOwn).toHaveBeenCalledWith('shared-files');
  });

  it('opens and closes the menu, keeps the keyboard on ⋯ and closes on a view', () => {
    const t = setup();
    const more = document.querySelector<HTMLButtonElement>('#open-tool-more')!;
    more.click();
    expect(t.menu.hidden).toBe(false);
    expect(more.getAttribute('aria-expanded')).toBe('true');
    t.key(document.querySelector('#open-memory')!, { key: 'Escape' });
    expect(t.menu.hidden).toBe(true);
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(more);
    more.click();
    document.querySelector<HTMLButtonElement>('#open-instructions')!.click();
    expect(t.menu.hidden).toBe(true);
    expect(t.openOwn).toHaveBeenCalledWith('instructions');
  });

  it('has one tab stop, which the arrows, Home and End move along the bar', () => {
    const t = setup();
    const stops = () =>
      [...t.root.querySelectorAll<HTMLButtonElement>('button')]
        .filter((b) => b.tabIndex === 0)
        .map((b) => b.id);
    expect(stops()).toEqual(['open-project-home']);
    const tasks = document.querySelector<HTMLButtonElement>('#open-tasks')!;
    tasks.focus();
    expect(stops()).toEqual(['open-tasks']);
    t.key(tasks, { key: 'ArrowRight' });
    expect(document.activeElement?.id).toBe('open-today');
    t.key(document.activeElement!, { key: 'End' });
    expect(document.activeElement?.id).toBe('open-tool-more');
    t.key(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement?.id).toBe('open-project-home');
    t.key(document.activeElement!, { key: 'ArrowLeft' });
    expect(document.activeElement?.id).toBe('open-tool-more');
    t.key(document.activeElement!, { key: 'ArrowDown' });
    expect(t.menu.hidden).toBe(false);
    expect(document.activeElement?.id).toBe('open-memory');
  });

  it('moves a view with Alt and the arrows, and says where it went', () => {
    const t = setup();
    const today = document.querySelector<HTMLButtonElement>('#open-today')!;
    today.focus();
    t.key(today, { key: 'ArrowLeft', altKey: true });
    expect(t.saveOrder).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'orchid' }),
      [
        'project-home',
        'today',
        'tasks',
        'upcoming',
        'runs',
        'chat',
        'shared-files',
        'memory',
        'instructions',
      ],
    );
    expect(document.querySelector('#tool-status')?.textContent).toBe(
      'Today moved to place 2 of 9',
    );
    // Past the last slot it goes behind ⋯, and the message says so.
    const files =
      document.querySelector<HTMLButtonElement>('#open-shared-files')!;
    t.key(files, { key: 'ArrowRight', altKey: true });
    expect(document.querySelector('#tool-status')?.textContent).toBe(
      'Shared files moved behind More, place 8 of 9',
    );
  });

  it('moves nothing at the ends, or with no project to save to', () => {
    const t = setup();
    const home =
      document.querySelector<HTMLButtonElement>('#open-project-home')!;
    t.key(home, { key: 'ArrowLeft', altKey: true });
    expect(t.saveOrder).not.toHaveBeenCalled();
    t.state.project = undefined;
    t.bar.render();
    const tasks = document.querySelector<HTMLButtonElement>('#open-tasks')!;
    t.key(tasks, { key: 'ArrowRight', altKey: true });
    expect(t.saveOrder).not.toHaveBeenCalled();
  });

  it('keeps the keyboard where it was when the order is drawn again', () => {
    const t = setup();
    const tasks = document.querySelector<HTMLButtonElement>('#open-tasks')!;
    tasks.focus();
    t.bar.render();
    expect(document.activeElement).toBe(tasks);
    // A changed order moves the buttons; the focused one keeps the keys.
    t.state.project = project({ views: ['chat', 'tasks'], tiles: false });
    t.bar.render();
    expect(document.activeElement).toBe(tasks);
    expect(t.ids(t.root).slice(0, 2)).toEqual(['chat', 'tasks']);
  });

  it('shows on ⋯ what waits behind it, and that a view behind it is open', async () => {
    setup();
    // A count in the menu: Memory has something waiting.
    const memory = document.querySelector<HTMLElement>('#open-memory')!;
    createCountBadge(memory, 'corner').set({
      kind: 'waiting',
      value: 2,
      words: '2 things need you',
    });
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve));
    const more = document.querySelector<HTMLElement>('#open-tool-more')!;
    expect(more.querySelector('.count-waiting')?.textContent).toBe('2');
    memory.setAttribute('aria-pressed', 'true');
    await new Promise((resolve) => setTimeout(resolve));
    expect(more.dataset['current']).toBe('true');
  });

  it('places a row another module adds later', async () => {
    const t = setup();
    const late = document.createElement('button');
    late.id = 'open-chat-late';
    t.root.append(late);
    await new Promise((resolve) => setTimeout(resolve));
    // Unknown rows stay where they are, after the views.
    expect(t.root.contains(late)).toBe(true);
    expect(t.ids(t.root)[0]).toBe('project-home');
  });
});

/** A drag event that carries `id`, as the browser makes one. */
function drag(type: string, id?: string, at: Partial<DragEventInit> = {}) {
  const store = new Map<string, string>();
  if (id) store.set(VIEW_DRAG_TYPE, id);
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    clientX: at.clientX ?? 0,
    clientY: at.clientY ?? 0,
    relatedTarget: null,
    dataTransfer: {
      types: id ? [VIEW_DRAG_TYPE] : [],
      setData: (kind: string, value: string) => store.set(kind, value),
      getData: (kind: string) => store.get(kind) ?? '',
      effectAllowed: '',
      dropEffect: '',
    },
  });
  return event;
}

describe('dragging views', () => {
  function rect(element: Element, left: number, width = 20) {
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
      left,
      right: left + width,
      top: 0,
      bottom: 20,
      width,
      height: 20,
      x: left,
      y: 0,
      toJSON: () => ({}),
    });
  }

  it('drops a view before another on the bar and saves the order', () => {
    const t = setup();
    const runs = document.querySelector('#open-runs')!;
    const tasks = document.querySelector('#open-tasks')!;
    rect(tasks, 20);
    runs.dispatchEvent(drag('dragstart', 'runs'));
    tasks.dispatchEvent(drag('dragover', 'runs', { clientX: 22 }));
    expect(tasks.getAttribute('data-drop')).toBe('before');
    tasks.dispatchEvent(drag('drop', 'runs', { clientX: 22 }));
    expect(t.saveOrder.mock.calls[0]?.[1].slice(0, 3)).toEqual([
      'project-home',
      'runs',
      'tasks',
    ]);
    expect(document.querySelector('[data-drop]')).toBeNull();
  });

  it('drops on ⋯ to send a view behind it, which pulls the next one up', () => {
    const t = setup();
    const today = document.querySelector('#open-today')!;
    today.dispatchEvent(drag('dragstart', 'today'));
    document
      .querySelector('#open-tool-more')!
      .dispatchEvent(drag('drop', 'today'));
    const [, order] = t.saveOrder.mock.calls[0]!;
    expect(order.slice(0, 7)).not.toContain('today');
    expect(order[7]).toBe('today');
    expect(order[6]).toBe('memory');
  });

  it('opens the menu when a drag rests on ⋯, so a view can be dropped in it', () => {
    vi.useFakeTimers();
    try {
      const t = setup();
      document
        .querySelector('#open-today')!
        .dispatchEvent(drag('dragstart', 'today'));
      document
        .querySelector('#open-tool-more')!
        .dispatchEvent(drag('dragenter', 'today'));
      expect(t.menu.hidden).toBe(true);
      vi.advanceTimersByTime(500);
      expect(t.menu.hidden).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignores drags of anything else, and a drop with no project', () => {
    const t = setup();
    const over = drag('dragover');
    document.querySelector('#open-tasks')!.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(false);
    t.state.project = undefined;
    t.bar.render();
    const tasks = document.querySelector('#open-tasks')!;
    tasks.dispatchEvent(drag('dragstart', 'tasks'));
    tasks.dispatchEvent(drag('drop', 'tasks'));
    expect(t.saveOrder).not.toHaveBeenCalled();
  });

  it('holds off redrawing during a drag and draws what changed after it', () => {
    const t = setup();
    const tasks = document.querySelector('#open-tasks')!;
    tasks.dispatchEvent(drag('dragstart', 'tasks'));
    t.state.project = project({ views: ['chat'], tiles: false });
    t.bar.render();
    expect(t.ids(t.root)[0]).toBe('project-home');
    tasks.dispatchEvent(drag('dragend', 'tasks'));
    expect(t.ids(t.root)[0]).toBe('chat');
  });
});
