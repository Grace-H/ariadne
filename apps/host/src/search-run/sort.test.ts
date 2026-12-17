import { type MailSearchHit, type SearchQuery } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import { runSearch } from './run.ts';
import { sortDatesOf } from './sort.ts';
import { searchSources } from './sources.ts';

let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  // The project store sets the tables the stores share up.
  new ProjectStore(database.db, pages, tasks);
});
afterEach(() => database.close());

const query = (sort?: SearchQuery['sort']): SearchQuery => ({
  words: 'lantern',
  phrases: [],
  excluded: [],
  titleOnly: false,
  ...(sort ? { sort } : {}),
});

/** Sets a page's or task's times, which the stores stamp with now. */
function stamp(
  table: 'pages' | 'tasks',
  id: string,
  created: string,
  changed: string,
) {
  database.db.$client
    .prepare(`UPDATE ${table} SET created_at = ?, updated_at = ? WHERE id = ?`)
    .run(created, changed, id);
}

const mail = (id: number, date: string): MailSearchHit => ({
  id,
  folder: 'inbox',
  from: { name: 'Ada', address: 'ada@example.com' },
  subject: 'Lantern',
  date,
  seen: true,
  snippet: '',
  place: null,
});

function run(sort?: SearchQuery['sort'], found: MailSearchHit[] = []) {
  const sources = { ...searchSources({ pages, tasks }), mail: () => found };
  return runSearch(
    sources,
    { query: query(sort), kinds: { page: 5, task: 5, mail: 5 }, offset: 0 },
    sortDatesOf(database.db),
  );
}

describe('search.run sort', () => {
  it('orders pages by when they changed, or were created, newest or oldest first', async () => {
    const a = pages.create(null, 'Lantern A');
    const b = pages.create(null, 'Lantern B');
    const c = pages.create(null, 'Lantern C');
    stamp(
      'pages',
      a.id,
      '2026-01-01T00:00:00.000Z',
      '2026-12-03T00:00:00.000Z',
    );
    stamp(
      'pages',
      b.id,
      '2026-03-01T00:00:00.000Z',
      '2026-12-01T00:00:00.000Z',
    );
    stamp(
      'pages',
      c.id,
      '2026-02-01T00:00:00.000Z',
      '2026-12-02T00:00:00.000Z',
    );
    const titles = async (sort?: SearchQuery['sort']) =>
      (await run(sort)).page?.hits.map((hit) => hit.title);
    expect(await titles('changed')).toEqual([
      'Lantern A',
      'Lantern C',
      'Lantern B',
    ]);
    expect(await titles('newest')).toEqual([
      'Lantern B',
      'Lantern C',
      'Lantern A',
    ]);
    expect(await titles('oldest')).toEqual([
      'Lantern A',
      'Lantern C',
      'Lantern B',
    ]);
    // Without a sort the best match order is untouched; the total is too.
    const plain = await run();
    expect(plain.page?.total).toBe(3);
    expect(plain.page?.hits.map((hit) => hit.title)).toHaveLength(3);
  });

  it('orders tasks and holds each kind to its own date', async () => {
    const old = tasks.add('Lantern old');
    const fresh = tasks.add('Lantern fresh');
    stamp(
      'tasks',
      old.id,
      '2026-01-01T00:00:00.000Z',
      '2026-12-09T00:00:00.000Z',
    );
    stamp(
      'tasks',
      fresh.id,
      '2026-06-01T00:00:00.000Z',
      '2026-11-01T00:00:00.000Z',
    );
    const titles = async (sort: SearchQuery['sort']) =>
      (await run(sort)).task?.hits.map((hit) => hit.title);
    expect(await titles('changed')).toEqual(['Lantern old', 'Lantern fresh']);
    expect(await titles('newest')).toEqual(['Lantern fresh', 'Lantern old']);
    const found = [
      mail(1, '2026-12-01T00:00:00.000Z'),
      mail(2, '2026-12-05T00:00:00.000Z'),
    ];
    expect(
      (await run('newest', found)).mail?.hits.map((hit) => hit.id),
    ).toEqual([2, 1]);
    expect(
      (await run('oldest', found)).mail?.hits.map((hit) => hit.id),
    ).toEqual([1, 2]);
  });

  it('sorts before the page is cut, so the newest of all comes first', async () => {
    for (let i = 1; i <= 8; i++) {
      const page = pages.create(null, `Lantern ${i}`);
      stamp(
        'pages',
        page.id,
        `2026-01-0${i}T00:00:00.000Z`,
        `2026-02-0${i}T00:00:00.000Z`,
      );
    }
    const sources = searchSources({ pages, tasks });
    const answer = await runSearch(
      sources,
      { query: query('newest'), kinds: { page: 3 }, offset: 0 },
      sortDatesOf(database.db),
    );
    expect(answer.page?.total).toBe(8);
    expect(answer.page?.hits.map((hit) => hit.title)).toEqual([
      'Lantern 8',
      'Lantern 7',
      'Lantern 6',
    ]);
  });
});
