// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  headings,
  input,
  kindTab,
  methods,
  press,
  setUp,
} from '../search-palette-test-setup.ts';

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('search window kinds, groups and keys', () => {
  it('shows each kind’s count on its tab and narrows to the tab pressed, keeping the keys in the box', async () => {
    const t = setUp();
    t.answers['pages.search'] = [
      { id: 'p1', title: 'Lunch notes', snippet: '' },
      { id: 'p2', title: 'Lunch plan', snippet: '' },
    ];
    t.answers['mail.search'] = [
      {
        id: 7,
        from: { name: 'Ann Lee', address: 'ann@example.com' },
        subject: 'Lunch',
        date: '2026-12-10T08:00:00.000Z',
        seen: false,
        snippet: '',
      },
    ];
    await t.type('lunch');
    const tab = (name: string) =>
      document.querySelector<HTMLButtonElement>(
        `.palette-tab[data-tab=${name}]`,
      )!;
    expect(tab('all').textContent).toBe('All3');
    expect(tab('page').textContent).toBe('Pages2');
    expect(tab('task').textContent).toBe('Tasks0');
    expect(kindTab()).toBe('All');
    t.sources.mockClear();
    tab('task').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    tab('task').click();
    await vi.advanceTimersByTimeAsync(100);
    expect(kindTab()).toBe('Tasks');
    expect(t.sources).toHaveBeenCalledWith('tasks.search', {
      query: 'lunch',
      limit: 50,
    });
    expect(document.activeElement).toBe(input());
    // Tab and Shift+Tab move between the kinds.
    await press('Tab');
    expect(kindTab()).toBe('Runs');
    await press('Tab', { shiftKey: true });
    await press('Tab', { shiftKey: true });
    expect(kindTab()).toBe('Pages');
    await press('Tab', { shiftKey: true });
    await press('Tab', { shiftKey: true });
    // Round the start to the last kind, under More.
    expect(kindTab()).toBe('Browser');
    expect(input().value).toBe('lunch');
  });

  it('goes to a kind from its Show all, and pages through more than 50', async () => {
    const t = setUp();
    t.answers['pages.search'] = [];
    t.answers['tasks.search'] = Array.from({ length: 60 }, (_, i) => ({
      id: `t${i}`,
      key: `T-${i}`,
      title: `Fix bug ${i}`,
      status: 'todo',
    }));
    await t.type('bug');
    expect(headings()).toEqual(['Top result', 'Tasks']);
    const all = document.querySelector<HTMLButtonElement>('.palette-show-all')!;
    expect(all.textContent).toBe('Show all 60');
    all.click();
    await vi.advanceTimersByTimeAsync(100);
    expect(kindTab()).toBe('Tasks');
    expect(t.rows()).toHaveLength(50);
    // Near the end, the keys ask for the next rows.
    await press('ArrowUp');
    expect(t.rows()).toHaveLength(60);
    expect(t.rows().at(-1)).toBe('Fix bug 59T-59To do');
  });

  it('stops asking for more rows once none are left', async () => {
    const t = setUp();
    t.answers['pages.search'] = [];
    t.answers['tasks.search'] = Array.from({ length: 60 }, (_, i) => ({
      id: `t${i}`,
      key: `T-${i}`,
      title: `Fix bug ${i}`,
      status: 'todo',
    }));
    await t.type('bugs');
    document.querySelector<HTMLButtonElement>('.palette-show-all')!.click();
    await vi.advanceTimersByTimeAsync(1000);
    await press('ArrowUp');
    expect(t.rows()).toHaveLength(60);
    const runs = () =>
      methods(t.call).filter((method) => method === 'search.run').length;
    const asked = runs();
    await press('ArrowUp');
    await press('ArrowUp');
    expect(runs()).toBe(asked);
  });

  it('lists the keys that work now as buttons, and opens a page in a new window with Ctrl+Enter', async () => {
    const t = setUp();
    t.answers['pages.search'] = [{ id: 'p1', title: 'Cave', snippet: '' }];
    t.answers['tasks.search'] = [
      { id: 't1', key: 'T-1', title: 'Dig a cave', status: 'doing' },
    ];
    await t.type('cave');
    const hints = () =>
      [...document.querySelectorAll('.palette-hint')].map(
        (hint) => hint.textContent,
      );
    expect(hints()).toEqual([
      '↑↓ Move',
      '↵ Open',
      'Ctrl ↵ New window',
      'Ctrl ↑↓ Groups',
      'Tab Next kind',
      'Ctrl K Actions',
      'Ctrl F Filter',
      'Alt S Sort',
      'Ctrl I Preview',
      'Esc Close',
    ]);
    // The highlighted row shows its key; the others their date.
    expect(
      document.querySelector('[aria-selected=true] .hit-keys')?.textContent,
    ).toBe('↵ Open → Actions');
    const pressHint = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('.palette-hint')]
        .find((hint) => hint.textContent?.endsWith(label))!
        .click();
    pressHint('Move');
    // A task has no second action.
    expect(hints()).not.toContain('Ctrl ↵ New window');
    pressHint('Next kind');
    await vi.advanceTimersByTimeAsync(100);
    expect(kindTab()).toBe('Pages');
    await press('Enter', { ctrlKey: true });
    expect(t.openPageWindow).toHaveBeenCalledWith('p1');
  });

  it('picks a kind under More, and gives the keys back to the box', async () => {
    const t = setUp();
    await t.type('lunch');
    const more = document.querySelector<HTMLButtonElement>('.palette-more')!;
    expect(more.textContent).toBe('More');
    more.click();
    const items = [
      ...document.querySelectorAll<HTMLElement>(
        '.palette-tabs [role^=menuitem]',
      ),
    ];
    expect(items.map((item) => item.textContent)).toEqual([
      'Mail (0)',
      'Calendar (0)',
      'Files',
      'Browser (0)',
    ]);
    items[0]!.click();
    await vi.advanceTimersByTimeAsync(100);
    expect(kindTab()).toBe('Mail');
    expect(document.activeElement).toBe(input());
    expect(t.sources).toHaveBeenCalledWith('mail.search', {
      query: 'lunch',
      limit: 50,
    });
  });

  it('jumps between groups with Ctrl+Up and Ctrl+Down', async () => {
    const t = setUp();
    t.answers['pages.search'] = [
      { id: 'p1', title: 'Cave', snippet: '' },
      { id: 'p2', title: 'Cave map', snippet: '' },
    ];
    t.answers['tasks.search'] = [
      { id: 't1', key: 'T-1', title: 'Dig', status: 'todo' },
    ];
    await t.type('cave');
    expect(headings()).toEqual(['Top result', 'Pages', 'Tasks']);
    const active = () =>
      document.querySelector('[aria-selected=true] .hit-title')?.textContent;
    await press('ArrowDown', { ctrlKey: true });
    expect(active()).toBe('Cave map');
    await press('ArrowDown', { ctrlKey: true });
    expect(active()).toBe('Dig');
    await press('ArrowUp', { ctrlKey: true });
    expect(active()).toBe('Cave map');
  });

  it('previews the highlighted page with Ctrl+I, and only once the row stays', async () => {
    const t = setUp();
    t.answers['pages.search'] = [
      { id: 'p1', title: 'Cave', snippet: '' },
      { id: 'p2', title: 'Cave map', snippet: '' },
    ];
    t.answers['pages.markdown'] = {
      markdown: 'Intro\n\nThe cave is deep',
    };
    await t.type('cave');
    const pane = () => document.querySelector<HTMLElement>('.palette-preview')!;
    expect(pane().hidden).toBe(true);
    await press('i', { ctrlKey: true });
    expect(pane().hidden).toBe(false);
    expect(
      document.querySelector('#palette')?.getAttribute('data-preview'),
    ).toBe('on');
    await vi.advanceTimersByTimeAsync(300);
    expect(pane().querySelector('h3')?.textContent).toBe('Cave');
    expect(pane().querySelector('mark')?.textContent).toBe('cave');
    const loads = () =>
      methods(t.call).filter((method) => method === 'pages.markdown').length;
    expect(loads()).toBe(1);
    // Moving on reads the next row; PgDn scrolls without leaving the box.
    await press('ArrowDown');
    await vi.advanceTimersByTimeAsync(300);
    expect(loads()).toBe(2);
    await press('PageDown');
    expect(document.activeElement).toBe(input());
    // Off again, and it is remembered.
    await press('i', { ctrlKey: true });
    expect(pane().hidden).toBe(true);
    expect(localStorage.getItem('ariadne:search-preview')).toBeNull();
  });
});
