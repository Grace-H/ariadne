// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSidebarResize, SIDEBAR_WIDTH_KEY } from './resize.ts';

const project = (width?: number | null): Project =>
  ({
    id: 'orchid',
    name: 'Orchid',
    sidebar: { views: [], tiles: false, ...(width ? { width } : {}) },
  }) as unknown as Project;

function setup(chosen: Project | null = project()) {
  document.body.innerHTML =
    '<aside id="side"><div id="edge" tabindex="0"></div></aside>';
  const handle = document.getElementById('edge')!;
  const sidebar = document.getElementById('side')!;
  handle.setPointerCapture = vi.fn();
  sidebar.getBoundingClientRect = () => ({ left: 64 }) as DOMRect;
  const saved: [Project, number | null][] = [];
  const store = new Map<string, string>();
  const state = { chosen: chosen ?? undefined };
  const resize = createSidebarResize({
    handle,
    sidebar,
    project: () => state.chosen,
    save: (p, width) => saved.push([p, width]),
    storage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    },
  });
  const pointer = (type: string, init: { clientX?: number; button?: number }) =>
    handle.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true }), {
        pointerId: 1,
        button: 0,
        ...init,
      }),
    );
  const key = (name: string, init: KeyboardEventInit = {}) =>
    handle.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: name,
        bubbles: true,
        cancelable: true,
        ...init,
      }),
    );
  const width = () => document.body.style.getPropertyValue('--sidebar-width');
  return { handle, resize, saved, store, state, pointer, key, width };
}

afterEach(() => {
  document.body.removeAttribute('style');
  document.body.className = '';
});

describe('the sidebar’s edge', () => {
  it('saves keys to the project they started on when another is chosen', () => {
    const t = setup();
    t.key('ArrowRight');
    t.state.chosen = { ...project(), id: 'quiet' };
    t.resize.render();
    expect(t.saved).toEqual([[expect.objectContaining({ id: 'orchid' }), 250]]);
    expect(t.width()).toBe('');
  });

  it('is a separator that says its range and width', () => {
    const t = setup();
    expect(t.handle.getAttribute('aria-valuemin')).toBe('200');
    expect(t.handle.getAttribute('aria-valuemax')).toBe('400');
    expect(t.handle.getAttribute('aria-valuenow')).toBe('240');
    expect(t.width()).toBe('');
  });

  it('follows the pointer within 200 and 400 px and saves once, when it lets go', () => {
    const t = setup();
    t.pointer('pointerdown', {});
    expect(document.body.classList.contains('sidebar-resizing')).toBe(true);
    t.pointer('pointermove', { clientX: 64 + 300 });
    expect(t.width()).toBe('min(300px, 45vw)');
    expect(t.handle.getAttribute('aria-valuenow')).toBe('300');
    t.pointer('pointermove', { clientX: 64 + 900 });
    expect(t.handle.getAttribute('aria-valuenow')).toBe('400');
    t.pointer('pointermove', { clientX: 5 });
    expect(t.handle.getAttribute('aria-valuenow')).toBe('200');
    t.pointer('pointermove', { clientX: 64 + 320 });
    expect(t.saved).toEqual([]);
    t.pointer('pointerup', {});
    expect(t.saved).toEqual([[expect.objectContaining({ id: 'orchid' }), 320]]);
    expect(document.body.classList.contains('sidebar-resizing')).toBe(false);
  });

  it('saves nothing for a press that moved nowhere, and goes back on a cancelled drag', () => {
    const t = setup(project(300));
    t.resize.render();
    t.pointer('pointerdown', {});
    t.pointer('pointerup', {});
    expect(t.saved).toEqual([]);
    t.pointer('pointerdown', {});
    t.pointer('pointermove', { clientX: 64 + 380 });
    t.key('Escape');
    expect(t.handle.getAttribute('aria-valuenow')).toBe('300');
    expect(t.saved).toEqual([]);
  });

  it('resets on a double-click, for the project and not for another button', () => {
    const t = setup(project(350));
    t.resize.render();
    expect(t.width()).toBe('min(350px, 45vw)');
    t.pointer('pointerdown', { button: 2 });
    expect(document.body.classList.contains('sidebar-resizing')).toBe(false);
    t.handle.dispatchEvent(new Event('dblclick', { bubbles: true }));
    expect(t.width()).toBe('');
    expect(t.saved).toEqual([
      [expect.objectContaining({ id: 'orchid' }), null],
    ]);
  });

  it('moves by 10 px on Left and Right, 50 with Shift, and saves a run of presses once', () => {
    vi.useFakeTimers();
    const t = setup();
    t.key('ArrowRight');
    t.key('ArrowRight');
    t.key('ArrowRight', { shiftKey: true });
    t.key('ArrowLeft');
    expect(t.handle.getAttribute('aria-valuenow')).toBe('300');
    expect(t.saved).toEqual([]);
    vi.advanceTimersByTime(400);
    expect(t.saved.map(([, width]) => width)).toEqual([300]);
    t.key('End');
    t.key('ArrowRight');
    expect(t.handle.getAttribute('aria-valuenow')).toBe('400');
    t.key('Home');
    expect(t.handle.getAttribute('aria-valuenow')).toBe('200');
    t.key('ArrowLeft', { shiftKey: true });
    expect(t.handle.getAttribute('aria-valuenow')).toBe('200');
    t.key('Enter');
    expect(t.handle.getAttribute('aria-valuenow')).toBe('240');
    expect(t.saved.at(-1)?.[1]).toBeNull();
    vi.useRealTimers();
  });

  it('saves a pending key press when the edge loses focus', () => {
    vi.useFakeTimers();
    const t = setup();
    t.key('ArrowRight');
    t.handle.dispatchEvent(new Event('blur'));
    expect(t.saved.map(([, width]) => width)).toEqual([250]);
    vi.advanceTimersByTime(400);
    expect(t.saved).toHaveLength(1);
    vi.useRealTimers();
  });

  it('keeps one width for All projects, apart from each project’s', () => {
    const t = setup(null);
    t.key('ArrowRight', { shiftKey: true });
    t.handle.dispatchEvent(new Event('blur'));
    expect(t.store.get(SIDEBAR_WIDTH_KEY)).toBe('290');
    expect(t.saved).toEqual([]);
    // A project with no width of its own has the usual one, not All projects'.
    t.state.chosen = project();
    t.resize.render();
    expect(t.width()).toBe('');
    t.state.chosen = undefined;
    t.resize.render();
    expect(t.width()).toBe('min(290px, 45vw)');
    t.resize.reset();
    expect(t.store.has(SIDEBAR_WIDTH_KEY)).toBe(false);
    expect(t.resize.changed()).toBe(false);
  });

  it('follows the width another window kept for All projects', () => {
    const t = setup(null);
    t.store.set(SIDEBAR_WIDTH_KEY, '333');
    window.dispatchEvent(
      new StorageEvent('storage', { key: SIDEBAR_WIDTH_KEY }),
    );
    expect(t.handle.getAttribute('aria-valuenow')).toBe('333');
  });

  it('shows what the host has when the project changes, but not under a drag', () => {
    const t = setup(project(300));
    t.resize.render();
    t.pointer('pointerdown', {});
    t.pointer('pointermove', { clientX: 64 + 260 });
    t.state.chosen = project(380);
    t.resize.render();
    expect(t.handle.getAttribute('aria-valuenow')).toBe('260');
    t.pointer('pointerup', {});
    t.resize.render();
    expect(t.handle.getAttribute('aria-valuenow')).toBe('380');
  });
});
