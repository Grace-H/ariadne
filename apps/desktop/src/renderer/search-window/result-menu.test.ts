// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  input,
  methods,
  openTab,
  press,
  setUp,
} from '../search-palette-test-setup.ts';
import { addResultActions } from './result-actions.ts';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const labels = () =>
  [...document.querySelectorAll('.palette-action-label')].map(
    (label) => label.textContent,
  );
const chosen = () =>
  document.querySelector('.palette-action[aria-selected=true]')?.textContent;
const menu = () => document.querySelector<HTMLElement>('.palette-actions')!;
const list = () => document.querySelector<HTMLElement>('#palette-results')!;
const hints = () =>
  [...document.querySelectorAll('.palette-hint')].map(
    (hint) => hint.textContent,
  );
const ctrlK = () => press('k', { ctrlKey: true });

/** A task, a chat and a run under one word. */
function withKinds(t: ReturnType<typeof setUp>) {
  t.answers['pages.search'] = [];
  t.answers['tasks.search'] = [
    { id: 't1', key: 'T-1', title: 'Dig a cave', status: 'doing' },
  ];
  t.answers['conversations.search'] = [
    { id: 'c1', title: 'Cave plans', snippet: '' },
  ];
}

describe('actions on a search result (#1494)', () => {
  it('shows the highlighted result’s actions with Ctrl+K and goes back to the results with Esc, the query kept', async () => {
    const t = setUp();
    withKinds(t);
    await t.type('cave');
    expect(menu().hidden).toBe(true);
    await ctrlK();
    expect(menu().hidden).toBe(false);
    expect(list().hidden).toBe(true);
    expect(labels()).toEqual([
      'Open',
      'Mark done',
      'Set status…',
      'Set priority…',
      'Move to project…',
      'Add to favourites',
      'Copy link',
      'Move to trash',
    ]);
    // The keys show, and the hints say what each does now.
    expect(hints()).toEqual(['↑↓ Move', '↵ Run', '← Results', 'Ctrl K Close']);
    await press('Escape');
    expect(menu().hidden).toBe(true);
    expect(list().hidden).toBe(false);
    expect(input().value).toBe('cave');
    expect(document.querySelector('#palette')!.hasAttribute('hidden')).toBe(
      false,
    );
    expect(hints()).toContain('Ctrl K Actions');
    // Ctrl+K again toggles.
    await ctrlK();
    await ctrlK();
    expect(menu().hidden).toBe(true);
  });

  it('opens with → only at the end of the box, and from the row’s right-click and ⋯', async () => {
    const t = setUp();
    withKinds(t);
    await t.type('cave');
    input().setSelectionRange(1, 1);
    await press('ArrowRight');
    expect(menu().hidden).toBe(true);
    input().setSelectionRange(4, 4);
    await press('ArrowRight');
    expect(menu().hidden).toBe(false);
    await press('ArrowLeft');
    expect(menu().hidden).toBe(true);
    // The row under the pointer, not the one the keys are on.
    const rows = document.querySelectorAll<HTMLElement>(
      '#palette-results li[role=option]',
    );
    rows[1]!.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    expect(menu().hidden).toBe(false);
    expect(menu().querySelector('.palette-actions-for')?.textContent).toBe(
      'Cave plans',
    );
    expect(labels()).toContain('Delete for good');
    await press('Escape');
    document.querySelector<HTMLElement>('#palette-results .hit-more')!.click();
    expect(menu().hidden).toBe(false);
    expect(menu().querySelector('.palette-actions-for')?.textContent).toBe(
      'Dig a cave',
    );
  });

  it('runs a task change with Undo, and lists the results again with the keys where they were', async () => {
    const t = setUp();
    withKinds(t);
    t.answers['tasks.search'] = [
      { id: 't1', key: 'T-1', title: 'Dig a cave', status: 'doing' },
      { id: 't2', key: 'T-2', title: 'Map the cave', status: 'todo' },
    ];
    t.answers['tasks.changeMany'] = { changed: [], undo: 'u-1' };
    await t.type('cave');
    await press('ArrowDown');
    const asked = methods(t.call).filter((m) => m === 'search.run').length;
    await ctrlK();
    await press('ArrowDown');
    expect(chosen()).toContain('Mark done');
    await press('Enter');
    await vi.advanceTimersByTimeAsync(100);
    expect(t.call).toHaveBeenCalledWith('tasks.changeMany', {
      ids: ['t2'],
      change: { field: 'status', status: 'done' },
    });
    // The window stays open on the same query, searched again.
    expect(menu().hidden).toBe(true);
    expect(
      methods(t.call).filter((m) => m === 'search.run').length,
    ).toBeGreaterThan(asked);
    expect(input().value).toBe('cave');
    const [text, undo] = t.showNotice.mock.calls[0]!;
    expect(text).toBe('T-2 is done.');
    // The keys stay on the row they were on.
    expect(
      document.querySelector('#palette-results [aria-selected=true]')
        ?.textContent,
    ).toContain('Map the cave');
    undo.run();
    expect(t.call).toHaveBeenCalledWith('tasks.undoMany', { undo: 'u-1' });
  });

  it('reaches a second level with → or Enter and goes back with ←', async () => {
    const t = setUp();
    withKinds(t);
    t.answers['tasks.changeMany'] = { changed: [], undo: null };
    await t.type('cave');
    await ctrlK();
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowDown');
    expect(chosen()).toContain('Move to project…');
    await press('ArrowRight');
    expect(labels()).toEqual(['Ember Run', 'Notes', 'No project']);
    await press('ArrowLeft');
    expect(labels()).toContain('Open');
    await press('ArrowRight');
    await press('ArrowDown');
    await press('Enter');
    await vi.advanceTimersByTimeAsync(100);
    expect(t.call).toHaveBeenCalledWith('tasks.changeMany', {
      ids: ['t1'],
      change: { field: 'project', projectId: 'empty' },
    });
    expect(t.showNotice.mock.calls[0]![0]).toBe('Moved T-1 to Notes.');
  });

  it('moves a task to the trash with Undo', async () => {
    const t = setUp();
    withKinds(t);
    t.answers['tasks.deleteMany'] = { deleted: ['t1'], trashed: ['t1'] };
    await t.type('cave');
    await ctrlK();
    await press('End');
    await press('Enter');
    await vi.advanceTimersByTimeAsync(100);
    expect(t.call).toHaveBeenCalledWith('tasks.deleteMany', { ids: ['t1'] });
    t.showNotice.mock.calls[0]![1].run();
    expect(t.call).toHaveBeenCalledWith('tasks.untrash', { ids: ['t1'] });
  });

  it('asks again before deleting a chat for good, and a first press changes nothing', async () => {
    const t = setUp();
    withKinds(t);
    t.answers['conversations.delete'] = { deleted: true };
    await t.type('cave');
    await press('ArrowDown');
    await ctrlK();
    expect(labels()).toEqual([
      'Open',
      'Add to favourites',
      'Move to project…',
      'Copy link',
      'Delete for good',
    ]);
    await press('End');
    await press('Enter');
    expect(labels()).toEqual(['Delete for good', 'Cancel']);
    expect(methods(t.call)).not.toContain('conversations.delete');
    await press('ArrowDown');
    await press('Enter');
    await vi.advanceTimersByTimeAsync(100);
    expect(methods(t.call)).not.toContain('conversations.delete');
    expect(menu().hidden).toBe(true);
    await ctrlK();
    await press('End');
    await press('Enter');
    await press('Enter');
    await vi.advanceTimersByTimeAsync(100);
    expect(t.call).toHaveBeenCalledWith('conversations.delete', { id: 'c1' });
  });

  it('stars a conversation and then offers to take the star off', async () => {
    const t = setUp();
    withKinds(t);
    await t.type('cave');
    await press('ArrowDown');
    await ctrlK();
    await press('ArrowDown');
    await press('Enter');
    await vi.advanceTimersByTimeAsync(100);
    expect(t.state.starred.has('conversation:c1')).toBe(true);
    await ctrlK();
    expect(labels()).toContain('Remove from favourites');
  });

  it('closes a tab of this window, and offers an other window’s tab only what it can do', async () => {
    const t = setUp();
    t.answers['pages.search'] = [];
    t.browser.push({
      version: 1,
      activeId: 'a',
      tabs: [openTab('a', { url: 'https://cave.example/', title: 'Cave map' })],
    });
    t.getOtherTabs.mockResolvedValue([
      {
        windowId: 2,
        id: 'b',
        url: 'https://other.example/cave',
        title: 'Cave other',
      } as never,
    ]);
    await t.type('map');
    await ctrlK();
    expect(labels()).toEqual(['Open', 'Copy address', 'Close tab']);
    await press('End');
    await press('Enter');
    await vi.advanceTimersByTimeAsync(100);
    expect(t.browserAction).toHaveBeenCalledWith({ type: 'close', id: 'a' });
    await press('Escape');
    await t.type('other');
    await ctrlK();
    expect(labels()).toEqual(['Open', 'Copy address']);
  });

  it('leaves Ctrl+Enter to the row’s second action while the menu is open', async () => {
    const t = setUp();
    withKinds(t);
    await t.type('cave');
    await ctrlK();
    await press('Enter', { ctrlKey: true });
    expect(t.showTasks).not.toHaveBeenCalled();
    expect(menu().hidden).toBe(false);
  });

  it('keeps typing in the query: a letter closes the menu and goes into the box', async () => {
    const t = setUp();
    withKinds(t);
    await t.type('cave');
    await ctrlK();
    input().value = 'caves';
    await press('s');
    expect(menu().hidden).toBe(true);
    expect(list().hidden).toBe(false);
  });

  it('runs Open from the menu, and a feature’s actions come after it', async () => {
    const t = setUp();
    withKinds(t);
    const run = vi.fn();
    const remove = addResultActions((hit) =>
      hit.kind === 'task' ? [{ label: 'Plan it', run }] : undefined,
    );
    await t.type('cave');
    await ctrlK();
    expect(labels().slice(0, 2)).toEqual(['Open', 'Plan it']);
    await press('ArrowDown');
    await press('Enter');
    expect(run).toHaveBeenCalled();
    await ctrlK();
    await press('Enter');
    expect(t.showTasks).toHaveBeenCalledWith('t1');
    remove();
  });

  it('has no menu for a command, and Ctrl+K there still selects the box', async () => {
    const t = setUp();
    await t.type('>new');
    await ctrlK();
    expect(menu().hidden).toBe(true);
    expect([...document.querySelectorAll('.hit-more')]).toHaveLength(0);
  });
});
