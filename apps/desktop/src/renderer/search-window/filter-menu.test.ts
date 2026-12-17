// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RpcParams } from '@ariadne/contracts';
import {
  chips,
  input,
  kindTab,
  methods,
  press,
  scope,
  setUp,
} from '../search-palette-test-setup.ts';

beforeEach(() => {
  vi.useFakeTimers();
  // A Wednesday, so "last week" is a day the tests can name.
  vi.setSystemTime(new Date('2026-12-16T12:00:00'));
});
afterEach(() => vi.useRealTimers());

const toolButton = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('.palette-tool')].find(
    (each) => each.textContent?.includes(name),
  )!;

/** The items of the menu open now, which is the one with an item in focus. */
const items = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '.palette-panel [role^=menuitem], #palette [role^=menuitem]',
    ),
  ].filter((item) => !item.closest('[hidden]'));

const itemTexts = () => items().map((item) => item.textContent);

async function choose(text: string) {
  const item = items().find((each) => each.textContent?.startsWith(text));
  expect(item, text).toBeDefined();
  item!.click();
  await vi.advanceTimersByTimeAsync(100);
}

/** The query the last `search.run` was asked. */
const lastQuery = (call: { mock: { calls: unknown[][] } }) =>
  (
    [...call.mock.calls]
      .reverse()
      .find(
        ([method]) => method === 'search.run',
      )![1] as RpcParams<'search.run'>
  ).query;

describe('the Filter menu', () => {
  it('lists every filter with its typed form, and Ctrl+F opens it from the box', async () => {
    const t = setUp();
    await t.type('lunch');
    await press('f', { ctrlKey: true });
    expect(itemTexts()).toEqual([
      'Kindpage:',
      'Project#',
      'Changed afterafter:',
      'Changed beforebefore:',
      'Exact phrase"…"',
      'Leave out-word',
      'Title onlyin:title',
      'Status (tasks)status:',
      'Priority (tasks)priority:',
      'From (mail)from:',
      'Created aftercreated:',
      'Statein:'.replace('in:', 'is:'),
    ]);
    expect(methods(t.call)).not.toContain('nothing');
  });

  it('sets a kind, changes it from its chip, and clears it, by mouse', async () => {
    const t = setUp();
    await t.type('lunch');
    toolButton('Filter').click();
    await choose('Kind');
    expect(itemTexts()[0]).toBe('Any kind');
    await choose('Tasks');
    expect(kindTab()).toBe('Tasks');
    expect(document.activeElement).toBe(input());
    // Kinds show as their tab, so the chip row holds none of them.
    expect(chips()).toEqual([]);
    toolButton('Filter').click();
    await choose('Kind');
    const ticked = () =>
      items().find((each) => each.getAttribute('aria-checked') === 'true')
        ?.textContent;
    expect(ticked()).toBe('Tasks');
    await choose('Runs');
    expect(kindTab()).toBe('Runs');
    toolButton('Filter').click();
    await choose('Kind');
    await choose('Any kind');
    expect(kindTab()).toBe('All');
  });

  it('sets a project, a day and title only, and a chip opens its values to change or remove it', async () => {
    const t = setUp();
    await t.type('lunch');
    toolButton('Filter').click();
    await choose('Project');
    await choose('Notes');
    expect(scope()).toContain('Notes');
    toolButton('Filter').click();
    await choose('Changed after');
    expect(itemTexts()[0]).toBe('Any time');
    await choose('Yesterday');
    toolButton('Filter').click();
    await choose('Title only');
    expect(chips()).toEqual(['From yesterday', 'Title only']);
    expect(lastQuery(t.call)).toMatchObject({
      titleOnly: true,
      after: { words: 'yesterday' },
    });
    // The chip opens the values of its filter, with the one in use ticked.
    document
      .querySelector<HTMLButtonElement>(
        '[data-filter=after] .search-chip-edit',
      )!
      .click();
    expect(
      items().find((each) => each.getAttribute('aria-checked') === 'true')
        ?.textContent,
    ).toBe('Yesterday');
    await choose('Last week');
    expect(chips()).toEqual(['From Dec 7', 'Title only']);
    // Title only has no values: pressing its chip turns it off.
    document
      .querySelector<HTMLButtonElement>(
        '[data-filter=titleOnly] .search-chip-edit',
      )!
      .click();
    await vi.advanceTimersByTimeAsync(100);
    expect(chips()).toEqual(['From Dec 7']);
    toolButton('Filter').click();
    await choose('Changed after');
    await choose('Any time');
    expect(chips()).toEqual([]);
    expect(document.activeElement).toBe(input());
  });

  it('sets a status, a priority, a state and a sender from the menu, and narrows the search', async () => {
    const t = setUp();
    await t.type('lunch');
    toolButton('Filter').click();
    await choose('Status');
    expect(itemTexts()).toEqual(['Any status', 'To do', 'In progress', 'Done']);
    await choose('In progress');
    toolButton('Filter').click();
    await choose('Priority');
    await choose('High');
    toolButton('Filter').click();
    await choose('State');
    await choose('Open');
    toolButton('Filter').click();
    await choose('State');
    await choose('Starred');
    expect(chips()).toEqual([
      'Status: In progress',
      'Priority: High',
      'Open · Starred',
    ]);
    expect(lastQuery(t.call)).toMatchObject({
      status: 'doing',
      priority: 'high',
      is: ['open', 'starred'],
    });
    // A ticked state is taken off by picking it again; the rest stay.
    document
      .querySelector<HTMLButtonElement>('[data-filter=is] .search-chip-edit')!
      .click();
    await choose('Open');
    expect(chips()).toEqual([
      'Status: In progress',
      'Priority: High',
      'Starred',
    ]);
    // The sender is asked for in a field.
    toolButton('Filter').click();
    await choose('From');
    const field = document.querySelector<HTMLInputElement>(
      '.palette-prompt input',
    )!;
    field.value = 'Ada';
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await vi.advanceTimersByTimeAsync(100);
    // A task's status and a sender can't hold together: nothing is asked.
    expect(chips()).toContain('From Ada');
    expect(document.querySelector('.palette-empty')?.textContent).toContain(
      'nothing can match both',
    );
  });

  it('adds a phrase and a word to leave out from a field, and takes them off one by one', async () => {
    const t = setUp();
    await t.type('lunch');
    toolButton('Filter').click();
    await choose('Exact phrase');
    const field = document.querySelector<HTMLInputElement>(
      '.palette-prompt input',
    )!;
    expect(document.activeElement).toBe(field);
    field.value = 'lantern festival';
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(chips()).toEqual(['“lantern festival”']);
    expect(document.activeElement).toBe(input());
    expect(lastQuery(t.call)).toMatchObject({ phrases: ['lantern festival'] });
    toolButton('Filter').click();
    await choose('Exact phrase');
    expect(itemTexts()).toEqual([
      'Add exact phrase…',
      'Remove “lantern festival”',
    ]);
    await choose('Remove “lantern');
    expect(chips()).toEqual([]);
    expect(lastQuery(t.call)).toMatchObject({ phrases: [] });
    toolButton('Filter').click();
    await choose('Leave out');
    document.querySelector<HTMLInputElement>('.palette-prompt input')!.value =
      'boss';
    document
      .querySelector('.palette-prompt input')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
      );
    await vi.advanceTimersByTimeAsync(100);
    expect(chips()).toEqual(['−boss']);
  });

  it('closes with Escape, giving the keys back to the box', async () => {
    const t = setUp();
    await t.type('lunch');
    await press('f', { ctrlKey: true });
    expect(items().length).toBeGreaterThan(0);
    items()[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(document.activeElement).toBe(input());
    expect(document.querySelector('#palette')!.hasAttribute('hidden')).toBe(
      false,
    );
  });

  it('is a hint button, and is left out while commands are listed', async () => {
    const t = setUp();
    await t.type('lunch');
    const hint = [
      ...document.querySelectorAll<HTMLButtonElement>('.palette-hint'),
    ].find((each) => each.textContent?.endsWith('Filter'))!;
    hint.click();
    expect(itemTexts()).toContain('Title onlyin:title');
    input().value = '>';
    input().dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(100);
    expect(
      document.querySelector<HTMLElement>('.palette-toolbar')!.hidden,
    ).toBe(true);
  });
});

describe('chip menus', () => {
  it('gives the keys back to the box when Escape closes a chip’s values', async () => {
    const t = setUp();
    await t.type('lunch');
    toolButton('Filter').click();
    await choose('Changed after');
    await choose('Yesterday');
    document.querySelector<HTMLButtonElement>('.search-chip-edit')!.click();
    items()[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(document.activeElement).toBe(input());
  });
});

describe('the Sort menu', () => {
  it('orders the hits and sticks while the window is open, and Alt+S opens it', async () => {
    const t = setUp();
    await t.type('lunch');
    await press('s', { altKey: true });
    expect(itemTexts()[0]).toBe('Best match');
    items()[0]!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(lastQuery(t.call).sort).toBeUndefined();
    toolButton('Sort').click();
    expect(itemTexts()).toEqual([
      'Best match',
      'Recently changed',
      'Created, newest first',
      'Created, oldest first',
    ]);
    await choose('Recently changed');
    expect(lastQuery(t.call).sort).toBe('changed');
    expect(toolButton('Recently').dataset['sorted']).toBe('true');
    expect(document.activeElement).toBe(input());
    // Typing more keeps the order, and so does another kind.
    input().value = 'lunch plan';
    input().dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(100);
    await press('Tab');
    expect(lastQuery(t.call).sort).toBe('changed');
    toolButton('Recently').click();
    await choose('Created, oldest');
    expect(lastQuery(t.call).sort).toBe('oldest');
    toolButton('Created').click();
    await choose('Best match');
    expect(lastQuery(t.call).sort).toBeUndefined();
  });

  it('has no Top result while sorted by date', async () => {
    const t = setUp();
    t.answers['pages.search'] = [
      { id: 'p1', title: 'Lunch notes', snippet: '' },
      { id: 'p2', title: 'Lunch plan', snippet: '' },
    ];
    await t.type('lunch');
    const headings = () =>
      [...document.querySelectorAll('.palette-heading > div')].map(
        (each) => each.textContent,
      );
    expect(headings()).toContain('Top result');
    toolButton('Sort').click();
    await choose('Created, newest');
    expect(headings()).not.toContain('Top result');
  });

  it('starts again with the best match when the window opens anew', async () => {
    const t = setUp();
    await t.type('lunch');
    toolButton('Sort').click();
    await choose('Recently changed');
    await press('Escape');
    await t.type('lunch');
    expect(lastQuery(t.call).sort).toBeUndefined();
  });
});
