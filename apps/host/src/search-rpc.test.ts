import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import { PageStore } from './pages.ts';
import { ProjectStore } from './projects.ts';
import { meaningPlaces } from './search-places.ts';
import { meaningFilter } from './search-scope.ts';
import { TaskStore } from './tasks/store.ts';

let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
});
afterEach(() => database.close());

const setChanged = (table: 'pages' | 'tasks', id: string, at: string) =>
  database.db.$client
    .prepare(`UPDATE ${table} SET updated_at = ? WHERE id = ?`)
    .run(at, id);

describe('meaningFilter', () => {
  it('keeps everything when nothing narrows', () => {
    expect(meaningFilter(database.db, {})).toBeUndefined();
  });

  it('keeps to a kind, a project and a span, never trashed pages', () => {
    const game = new ProjectStore(database.db, pages, tasks).create('Game');
    const page = pages.create(null, 'In game', undefined, game.id);
    const loose = pages.create(null, 'Loose');
    const trashed = pages.create(null, 'Gone', undefined, game.id);
    pages.delete(trashed.id);
    const task = tasks.add('Task in game', { projectId: game.id });
    setChanged('pages', page.id, '2026-12-05T10:00:00.000Z');
    setChanged('pages', loose.id, '2026-12-01T10:00:00.000Z');
    setChanged('tasks', task.id, '2026-12-01T10:00:00.000Z');

    const inGame = meaningFilter(database.db, { projectId: game.id })!;
    expect(inGame('page', page.id)).toBe(true);
    expect(inGame('page', loose.id)).toBe(false);
    expect(inGame('page', trashed.id)).toBe(false);
    expect(inGame('task', task.id)).toBe(true);

    const pagesOnly = meaningFilter(database.db, { kind: 'page' })!;
    expect(pagesOnly('task', task.id)).toBe(false);
    expect(pagesOnly('page', loose.id)).toBe(true);

    const late = meaningFilter(database.db, {
      after: '2026-12-03T00:00:00Z',
    })!;
    expect(late('page', page.id)).toBe(true);
    expect(late('page', loose.id)).toBe(false);
    expect(late('task', task.id)).toBe(false);
  });
});

it('distinguishes identical titles and follows parent renames for word and meaning hits', () => {
  const game = new ProjectStore(database.db, pages, tasks).create('Game');
  const parent = pages.create(null, 'Design', undefined, game.id);
  const child = pages.create(parent.id, 'Notes');
  pages.create(null, 'Notes');
  const task = tasks.add('Notes', { projectId: game.id });
  expect(
    pages
      .search('Notes')
      .map((hit) => hit.place)
      .sort(),
  ).toEqual(['Game › Design', 'No project']);
  expect(tasks.search(task.key, { limit: 1 })[0]?.place).toBe('Game');
  pages.rename(parent.id, 'Levels');
  expect(
    pages.search('', { projectId: game.id }).find((hit) => hit.id === child.id)
      ?.place,
  ).toBe('Game › Levels');
  const match = { title: 'Notes', snippet: '', score: 1 };
  expect(
    meaningPlaces(database.db, [
      { ...match, kind: 'task', key: task.key, id: task.id },
      { ...match, kind: 'page', id: child.id },
    ]).map((hit) => hit.place),
  ).toEqual(['Game', 'Game › Levels']);
});
