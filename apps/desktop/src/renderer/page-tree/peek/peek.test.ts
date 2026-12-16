// @vitest-environment happy-dom
import type { Page, PagePeek } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALT_USED } from '../../title-bar/alt-used.ts';
import type { Shell } from '../../shell.ts';
import { createPeek } from './peek.ts';
import { listenForPeek } from './peek-events.ts';

const ONE = '00000000-0000-4000-8000-000000000001';
const TWO = '00000000-0000-4000-8000-000000000002';

const page = (id: string, title: string): Page => ({
  id,
  parentId: null,
  title,
  icon: '',
  position: 0,
  isTemplate: false,
  isDatabase: false,
  projectId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
  archivedAt: null,
});

const peekOf = (id: string, excerpt: string): PagePeek => ({
  id,
  excerpt,
  words: 3,
  subpages: 0,
  backlinks: 0,
  openComments: 0,
  editors: ['user'],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
});

function setup(workingIn?: string) {
  document.body.innerHTML = `<aside><ul id="tree" role="tree">
    <li role="treeitem" tabindex="0" data-id="${ONE}">One</li>
    <li role="treeitem" tabindex="-1" data-id="${TWO}">Two</li></ul></aside>`;
  const tree = document.querySelector<HTMLUListElement>('#tree')!;
  const call = vi.fn((_method: string, params: { id: string }) =>
    Promise.resolve(peekOf(params.id, `Start of ${params.id.slice(-1)}`)),
  );
  const pages = [page(ONE, 'One'), page(TWO, 'Two')];
  const shell = {
    api: {
      call,
      // The host has already said an agent works in `workingIn`.
      onHostEvent: (listener: (event: unknown) => void) => {
        if (workingIn)
          listener({
            type: 'event',
            event: 'runs.activity',
            data: {
              activity: [
                {
                  runId: '00000000-0000-4000-8000-0000000000aa',
                  title: 'Write the rules',
                  harness: 'claude',
                  projectId: null,
                  pageIds: [workingIn],
                },
              ],
            },
          });
        return () => {};
      },
      onHostState: () => () => {},
      getHostState: () => new Promise(() => {}),
    },
    connected: true,
    pagesById: new Map(pages.map((p) => [p.id, p])),
  } as unknown as Shell;
  const row = (id: string) =>
    tree.querySelector<HTMLElement>(`[data-id="${id}"]`) ?? undefined;
  const peek = createPeek(shell, { row });
  listenForPeek(tree, peek, stop.signal);
  const card = () => document.querySelector<HTMLElement>('.peek-card')!;
  const over = (id: string) =>
    row(id)!.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
  const key = (
    type: 'keydown' | 'keyup',
    key: string,
    target: Element = document.body,
  ) =>
    target.dispatchEvent(
      new KeyboardEvent(type, { key, bubbles: true, cancelable: true }),
    );
  const settle = () => vi.advanceTimersByTimeAsync(100);
  return { peek, call, card, over, key, settle, row, tree, shell };
}

let stop = new AbortController();
beforeEach(() => {
  stop = new AbortController();
  vi.useFakeTimers();
});
afterEach(() => {
  stop.abort();
  vi.useRealTimers();
});

describe('the sidebar peek', () => {
  it('shows the page while Alt is held over its row and closes when Alt is let go', async () => {
    const t = setup();
    const used = vi.fn();
    document.addEventListener(ALT_USED, used);
    t.over(ONE);
    expect(t.card().hidden).toBe(true);
    t.key('keydown', 'Alt');
    await t.settle();
    expect(t.card().hidden).toBe(false);
    expect(t.card().textContent).toContain('Start of 1');
    expect(t.card().getAttribute('role')).toBe('tooltip');
    expect(t.row(ONE)!.getAttribute('aria-describedby')).toBe(t.card().id);
    expect(used).toHaveBeenCalledTimes(1);
    t.key('keyup', 'Alt');
    expect(t.card().hidden).toBe(true);
    expect(t.row(ONE)!.hasAttribute('aria-describedby')).toBe(false);
    document.removeEventListener(ALT_USED, used);
  });

  it('shows nothing, and leaves Alt to the menu, when no row is under the pointer', async () => {
    const t = setup();
    const used = vi.fn();
    document.addEventListener(ALT_USED, used);
    t.key('keydown', 'Alt');
    await t.settle();
    expect(t.card().hidden).toBe(true);
    expect(used).not.toHaveBeenCalled();
    expect(t.call).not.toHaveBeenCalled();
    document.removeEventListener(ALT_USED, used);
  });

  it('shows the row the pointer moves to while Alt is held, loading one page at a time', async () => {
    const t = setup();
    t.key('keydown', 'Alt');
    t.over(ONE);
    t.over(TWO);
    await t.settle();
    expect(t.call).toHaveBeenCalledTimes(1);
    expect(t.call).toHaveBeenCalledWith('pages.peek', { id: TWO });
    expect(t.card().textContent).toContain('Start of 2');
  });

  it('stays closed while the host is away', async () => {
    const t = setup();
    t.shell.connected = false;
    t.over(ONE);
    t.key('keydown', 'Alt');
    await t.settle();
    expect(t.card().hidden).toBe(true);
    expect(t.call).not.toHaveBeenCalled();
  });

  it('closes when the pointer leaves the tree, and on Esc', async () => {
    const t = setup();
    t.over(ONE);
    t.key('keydown', 'Alt');
    await t.settle();
    t.tree.dispatchEvent(new MouseEvent('pointerleave'));
    expect(t.card().hidden).toBe(true);
    t.over(ONE);
    await t.settle();
    expect(t.card().hidden).toBe(false);
    t.key('keydown', 'Escape');
    expect(t.card().hidden).toBe(true);
  });

  it('peeks at the focused row with Space, never takes focus, and closes when focus moves', async () => {
    const t = setup();
    t.row(ONE)!.focus();
    t.key('keydown', ' ', t.row(ONE));
    await t.settle();
    expect(t.card().hidden).toBe(false);
    expect(document.activeElement).toBe(t.row(ONE));
    t.row(TWO)!.focus();
    expect(t.card().hidden).toBe(true);
    // Space again closes it.
    t.key('keydown', ' ', t.row(TWO));
    await t.settle();
    t.key('keydown', ' ', t.row(TWO));
    expect(t.card().hidden).toBe(true);
  });

  it('shows a page it has already loaded at once, until the page changes', async () => {
    const t = setup();
    t.over(ONE);
    t.key('keydown', 'Alt');
    await t.settle();
    t.key('keyup', 'Alt');
    t.key('keydown', 'Alt');
    expect(t.card().hidden).toBe(false);
    expect(t.call).toHaveBeenCalledTimes(1);
  });

  it('says which agent is working in the page, with the amber dot', async () => {
    const t = setup(ONE);
    t.over(ONE);
    t.key('keydown', 'Alt');
    await t.settle();
    expect(t.card().textContent).toContain(
      'Claude Code is working here: Write the rules',
    );
    expect(t.card().querySelector('.working-dot')).not.toBeNull();
    // Another page, where nobody works, shows none.
    t.key('keyup', 'Alt');
    t.over(TWO);
    t.key('keydown', 'Alt');
    await t.settle();
    expect(t.card().querySelector('.working-dot')).toBeNull();
  });

  it('does not go back to Loading… after the answer came', async () => {
    const t = setup();
    t.over(ONE);
    t.key('keydown', 'Alt');
    await t.settle();
    await vi.advanceTimersByTimeAsync(400);
    expect(t.card().textContent).toContain('Start of 1');
    expect(t.card().textContent).not.toContain('Loading');
  });

  it('says so when the page cannot be read', async () => {
    const t = setup();
    t.call.mockRejectedValueOnce(new Error('host away'));
    t.over(ONE);
    t.key('keydown', 'Alt');
    await t.settle();
    expect(t.card().textContent).toContain('Could not load a preview');
  });
});
