// @vitest-environment happy-dom
import { addFilter, addSort } from './query-test-setup.ts';
import type { Task, TaskLabel } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';

import { FILTERS_KEY } from './view-filters.ts';
import { setup, task } from './tasks-test-setup.ts';

const BUG: TaskLabel = {
  id: '00000000-0000-4000-9000-000000000101',
  name: 'Bug',
  color: 'red',
};

const tasks = (): Task[] => [
  { ...task('Crash', 'todo', 0), priority: 'urgent', labels: [BUG.id] },
  { ...task('Typo', 'todo', 1), priority: 'low', labels: [BUG.id] },
  { ...task('Docs', 'todo', 2), priority: 'urgent' },
];

const filterButton = (root: HTMLElement) =>
  [
    ...root.querySelectorAll<HTMLButtonElement>('.task-filter-group > button'),
  ][0]!;
const panel = (root: HTMLElement) =>
  root.querySelector<HTMLElement>('#task-filter-panel')!;
const chips = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLButtonElement>('.filter-chip')].map(
    (chip) => chip.textContent,
  );

describe('the shared task toolbar', () => {
  it('changes and clears conditions and keeps a focused chip across redraws', async () => {
    const t = setup(tasks());
    t.setLabels([BUG]);
    await t.view.show();
    filterButton(t.root).click();
    expect(panel(t.root).hidden).toBe(false);
    addFilter(t.root, 'Priority', 'urgent');
    addFilter(t.root, 'Labels', 'Bug', 'contains');
    expect(t.rows('todo')).toEqual(['Crash']);
    expect(chips(t.root).join(' ')).toContain('Bug');
    const first = t.root.querySelector<HTMLButtonElement>('.filter-chip')!;
    first.focus();
    await t.view.refresh();
    expect(document.activeElement).toBe(first);
    first.click();
    expect(t.rows('todo')).toEqual(['Crash', 'Typo']);
    t.root.querySelector<HTMLButtonElement>('.clear-filters')!.click();
    expect(t.rows('todo')).toHaveLength(3);
  });
  it('searches task keys and labels without saving the search', async () => {
    const list = tasks();
    const t = setup(list);
    t.setLabels([BUG]);
    await t.view.show();
    const search = t.root.querySelector<HTMLInputElement>('.db-search')!;
    search.value = list[1]!.key + ' bug';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(t.rows('todo')).toEqual(['Typo']));
    expect(t.stored.get(FILTERS_KEY) ?? '').not.toContain('bug');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(t.rows('todo')).toHaveLength(3);
  });
});

it('keeps a status filter and two sorts on every layout and through a restart', async () => {
  const rows = tasks();
  const stored = new Map<string, string>();
  const t = setup(
    [...rows, { ...task('Finished', 'done', 0), priority: 'urgent' }],
    stored,
  );
  await t.view.show();
  addFilter(t.root, 'Status', 'To do');
  addSort(t.root, 'Priority', 'descending');
  addSort(t.root, 'Title', 'descending');
  const titles = ['Docs', 'Crash', 'Typo'];
  expect(t.rows('todo')).toEqual(titles);
  const layout = (name: string) =>
    t.root
      .querySelector<HTMLButtonElement>(`button[data-layout="${name}"]`)!
      .click();
  layout('board');
  expect(t.cards('todo')).toEqual(titles);
  expect(t.cards('done')).toEqual([]);
  layout('table');
  expect(
    [...t.root.querySelectorAll('.task-db-table tbody .db-title')].map(
      (e) => e.textContent,
    ),
  ).toEqual(titles);
  layout('calendar');
  expect(t.root.querySelector('.task-calendar')?.textContent).toContain('Docs');
  expect(t.root.querySelector('.task-calendar')?.textContent).not.toContain(
    'Finished',
  );
  layout('timeline');
  expect(
    [...t.root.querySelectorAll('.calendar-undated .db-date-title')].map(
      (e) => e.textContent,
    ),
  ).toEqual(titles);
  layout('list');
  const next = setup(rows, stored);
  await next.view.show();
  expect(next.rows('todo')).toEqual(titles);
});
