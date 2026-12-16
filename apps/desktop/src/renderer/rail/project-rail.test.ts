// @vitest-environment happy-dom
import type { Project, RunActivity } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createProjectRail } from './project-rail.ts';

const project = (name: string, position: number, pinned = false): Project => ({
  id: name,
  name,
  icon: name === 'Loom' ? '🧵' : '',
  color: null,
  pinned,
  position,
  folders: [],
  ai: null,
  identityId: null,
  cloudRuns: false,
  codexCloudRuns: false,
  archivedAt: null,
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
});

function setup(projects: Project[], selected?: string) {
  document.body.innerHTML = `<nav>
    <button id="all"></button>
    <ul id="pinned"></ul><hr id="divider" />
    <ul id="list"></ul>
    <div id="menu" class="menu" hidden></div></nav>`;
  const $ = <T extends HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const state = { projects, selected };
  const select = vi.fn((id: string | undefined) => (state.selected = id));
  const pin = vi.fn();
  const move = vi.fn();
  const edit = vi.fn();
  const archive = vi.fn();
  let working: readonly RunActivity[] = [];
  const heard = new Set<() => void>();
  const rail = createProjectRail({
    activity: {
      list: () => working,
      onChange: (listener) => {
        heard.add(listener);
        return () => heard.delete(listener);
      },
    },
    pinnedList: $('pinned'),
    pinnedDivider: $('divider'),
    list: $('list'),
    allProjects: $('all'),
    menu: $('menu'),
    projects: () => state.projects,
    selected: () => state.selected,
    select,
    pin,
    move,
    edit,
    archive,
  });
  rail.setConnected(true);
  const names = (id: string) =>
    [...$(id).querySelectorAll('.rail-tile')].map((tile) =>
      tile.getAttribute('aria-label'),
    );
  const tile = (name: string) =>
    document.querySelector<HTMLButtonElement>(`.rail-tile[data-id="${name}"]`)!;
  const key = (target: HTMLElement, init: KeyboardEventInit) =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  const setWorking = (next: readonly RunActivity[]) => {
    working = next;
    for (const listener of heard) listener();
  };
  return {
    $,
    rail,
    state,
    select,
    pin,
    move,
    edit,
    archive,
    names,
    tile,
    key,
    setWorking,
  };
}

describe('project rail', () => {
  const projects = [
    project('Weave', 0),
    project('Loom', 1, true),
    project('Spindle', 2),
  ];

  it('marks a project with a dot while something in it waits, its count in its name', () => {
    const t = setup(projects);
    const weave = t.tile('Weave');
    t.rail.setWaiting({ Weave: 2, Loom: 1 });
    // Changed in place: nothing redraws under the pointer.
    expect(t.tile('Weave')).toBe(weave);
    expect(t.tile('Weave').querySelector('.rail-tile-dot')).not.toBeNull();
    expect(t.tile('Weave').getAttribute('aria-label')).toBe(
      'Weave, 2 things need you',
    );
    expect(t.tile('Weave').title).toBe('Weave, 2 things need you');
    expect(t.tile('Loom').getAttribute('aria-label')).toBe(
      'Loom, 1 thing needs you',
    );
    expect(t.tile('Spindle').querySelector('.rail-tile-dot')).toBeNull();
    expect(t.tile('Spindle').getAttribute('aria-label')).toBe('Spindle');

    t.rail.setWaiting({});
    expect(t.tile('Weave').querySelector('.rail-tile-dot')).toBeNull();
    expect(t.tile('Weave').getAttribute('aria-label')).toBe('Weave');
  });

  it('marks a project with an amber dot while an agent works in it, apart from the waiting dot', () => {
    const t = setup(projects);
    const run = (projectId: string, title: string): RunActivity => ({
      runId: `00000000-0000-4000-8000-00000000000${title.length}`,
      title,
      harness: 'claude',
      projectId,
      pageIds: [],
    });
    const weave = t.tile('Weave');
    t.rail.setWaiting({ Weave: 1 });
    t.setWorking([run('Weave', 'Fix saves'), run('Loom', 'Write rules')]);
    // In place, on the tile's row, not in the tile that holds the waiting dot.
    expect(t.tile('Weave')).toBe(weave);
    const mark = weave.closest('li')!.querySelector('.working-dot')!;
    expect(mark.getAttribute('aria-label')).toBe(
      'Claude Code is working in this project: Fix saves',
    );
    expect(mark.parentElement).toBe(weave.closest('li'));
    expect(weave.querySelector('.rail-tile-dot')).not.toBeNull();
    expect(weave.querySelector('.working-dot')).toBeNull();
    expect(
      t
        .tile('Loom')
        .closest('li')!
        .querySelector('.working-dot')
        ?.getAttribute('aria-label'),
    ).toBe('Claude Code is working in this project: Write rules');
    expect(
      t.tile('Spindle').closest('li')!.querySelector('.working-dot'),
    ).toBeNull();

    // A project with one agent working and another waiting shows both; a
    // redraw of the tiles keeps the mark.
    t.state.projects = [...projects, project('Mill', 3)];
    t.rail.render();
    expect(
      t.tile('Weave').closest('li')!.querySelector('.working-dot'),
    ).not.toBeNull();

    t.setWorking([]);
    expect(
      t.tile('Weave').closest('li')!.querySelector('.working-dot'),
    ).toBeNull();
  });

  it('lists pinned projects first, each named and showing its icon or letter', () => {
    const t = setup(projects);
    expect(t.names('pinned')).toEqual(['Loom']);
    expect(t.names('list')).toEqual(['Weave', 'Spindle']);
    expect(t.tile('Loom').textContent).toBe('🧵');
    expect(t.tile('Weave').textContent).toBe('W');
    expect(t.tile('Weave').title).toBe('Weave');
    expect(t.$('divider').hidden).toBe(false);
  });

  it('hides the pinned list and its divider when nothing is pinned', () => {
    const t = setup([project('Weave', 0)]);
    expect(t.$('pinned').hidden).toBe(true);
    expect(t.$('divider').hidden).toBe(true);
  });

  it('marks the chosen project, or All projects, and chooses on click', () => {
    const t = setup(projects, 'Spindle');
    expect(t.tile('Spindle').getAttribute('aria-current')).toBe('true');
    expect(t.$('all').hasAttribute('aria-current')).toBe(false);
    t.tile('Weave').click();
    expect(t.select).toHaveBeenLastCalledWith('Weave');
    t.$('all').click();
    expect(t.select).toHaveBeenLastCalledWith(undefined);
    t.rail.render();
    expect(t.$('all').getAttribute('aria-current')).toBe('true');
  });

  it('is one tab stop that the arrow keys, Home and End move through', () => {
    const t = setup(projects, 'Weave');
    const stops = () =>
      [...document.querySelectorAll<HTMLElement>('.rail-tile')]
        .filter((tile) => tile.tabIndex === 0)
        .map((tile) => tile.dataset.id);
    expect(stops()).toEqual(['Weave']);
    t.tile('Weave').focus();
    t.key(t.tile('Weave'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(t.tile('Loom'));
    t.key(t.tile('Loom'), { key: 'End' });
    expect(document.activeElement).toBe(t.tile('Spindle'));
    expect(stops()).toEqual(['Spindle']);
  });

  it('moves a project within its list with Alt and the arrows', () => {
    const t = setup(projects);
    t.key(t.tile('Spindle'), { key: 'ArrowUp', altKey: true });
    // Before Weave, at the top of all projects.
    expect(t.move).toHaveBeenCalledWith(projects[2], 0);
  });

  it('opens a menu from the keyboard that pins, archives and edits the project', () => {
    const t = setup(projects);
    t.tile('Weave').focus();
    t.key(t.tile('Weave'), { key: 'F10', shiftKey: true });
    const items = () => [
      ...t.$('menu').querySelectorAll<HTMLElement>('.menu-item'),
    ];
    expect(t.$('menu').hidden).toBe(false);
    expect(items().map((item) => item.textContent)).toEqual([
      'Pin to top',
      'Move down',
      'Archive project',
      'Edit project…',
    ]);
    expect(t.tile('Weave').getAttribute('aria-expanded')).toBe('true');
    items()[0]!.click();
    expect(t.pin).toHaveBeenCalledWith(projects[0], true);
    expect(t.$('menu').hidden).toBe(true);
    t.tile('Loom').dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        detail: 1,
      }),
    );
    expect(items().map((item) => item.textContent)).toEqual([
      'Unpin',
      'Archive project',
      'Edit project…',
    ]);
    items()[1]!.click();
    expect(t.archive).toHaveBeenCalledWith(projects[1]);
    t.key(t.tile('Loom'), { key: 'ContextMenu' });
    items()[2]!.click();
    expect(t.edit).toHaveBeenCalledWith(projects[1]);
  });

  it('waits to redraw while its menu is open', () => {
    const t = setup(projects);
    t.key(t.tile('Weave'), { key: 'ContextMenu' });
    t.state.projects = [...projects, project('Bobbin', 3)];
    t.rail.render();
    expect(t.names('list')).toEqual(['Weave', 'Spindle']);
    t.key(t.$('menu'), { key: 'Escape' });
    expect(t.names('list')).toEqual(['Weave', 'Spindle', 'Bobbin']);
    expect(document.activeElement).toBe(t.tile('Weave'));
  });

  it('reorders a dragged tile within its list, not into the pinned one', () => {
    const t = setup(projects);
    const drag = (type: string, target: HTMLElement, clientY = 0) => {
      const event = new DragEvent(type, { bubbles: true, cancelable: true });
      // happy-dom's DragEvent keeps neither of these from its options.
      Object.defineProperty(event, 'dataTransfer', {
        value: new DataTransfer(),
      });
      Object.defineProperty(event, 'clientY', { value: clientY });
      target.dispatchEvent(event);
      return event;
    };
    drag('dragstart', t.tile('Spindle'));
    // Over the pinned list: refused, so no drop marker.
    expect(drag('dragover', t.tile('Loom')).defaultPrevented).toBe(false);
    drag('drop', t.tile('Loom'));
    expect(t.move).not.toHaveBeenCalled();
    drag('dragstart', t.tile('Spindle'));
    // happy-dom lays nothing out: any pointer is past the middle, so after.
    expect(drag('dragover', t.tile('Weave'), 1).defaultPrevented).toBe(true);
    expect(t.tile('Weave').dataset.drop).toBe('after');
    drag('drop', t.tile('Weave'));
    expect(t.move).toHaveBeenCalledWith(projects[2], 1);
    expect(t.tile('Weave').dataset.drop).toBeUndefined();
  });

  it('turns its tiles off while the host is away', () => {
    const t = setup(projects);
    t.rail.setConnected(false);
    expect(t.tile('Weave').disabled).toBe(true);
    expect(t.$<HTMLButtonElement>('all').disabled).toBe(true);
  });
});

it('shows a live project status with its icon and accessible name', () => {
  const p = project('Garden', 0);
  const t = setup([p]);
  p.status = 'At risk';
  t.rail.render();
  expect(t.names('list')).toEqual(['Garden, At risk']);
  expect(t.$('list').querySelector('.rail-health svg')).not.toBeNull();
  expect(t.$('list').textContent).toContain('At risk');
});
