import {
  MAX_SEARCH_TOTAL,
  type MailSearchHit,
  type SearchQuery,
} from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import { runSearch, sourceQuery } from './run.ts';
import { searchSources, type SearchSources } from './sources.ts';

let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;
let projects: ProjectStore;

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  projects = new ProjectStore(database.db, pages, tasks);
});
afterEach(() => database.close());

/** A query of plain words, with whatever else a test sets. */
const query = (
  words: string,
  more: Partial<SearchQuery> = {},
): SearchQuery => ({
  words,
  phrases: [],
  excluded: [],
  titleOnly: false,
  ...more,
});

const mailHit = (id: number): MailSearchHit => ({
  id,
  folder: 'inbox',
  from: { name: 'Ada', address: 'ada@example.com' },
  subject: `Lantern ${id}`,
  date: '2026-12-10T09:00:00.000Z',
  seen: true,
  snippet: '',
  place: null,
});

/** Pages and tasks from the stores, and mail asked of a stand-in. */
function sources(mail: SearchSources['mail'] = () => [mailHit(1)]) {
  return { ...searchSources({ pages, tasks }), mail };
}

describe('search.run', () => {
  it('answers each kind with its hits and its total, and pages past 50', async () => {
    for (let i = 1; i <= 120; i++) pages.create(null, `Lantern ${i}`);
    tasks.add('Light the lantern');
    const first = await runSearch(sources(), {
      query: query('lantern'),
      kinds: { page: 50, task: 5, mail: 5 },
      offset: 0,
    });
    expect(first.page?.total).toBe(120);
    expect(first.page?.hits).toHaveLength(50);
    expect(first.task).toEqual({
      hits: [expect.objectContaining({ title: 'Light the lantern' })],
      total: 1,
    });
    expect(first.mail?.total).toBe(1);
    expect(first.failed).toEqual([]);
    // The next pages follow on, in the same order, with nothing twice.
    const second = await runSearch(sources(), {
      query: query('lantern'),
      kinds: { page: 50 },
      offset: 50,
    });
    const third = await runSearch(sources(), {
      query: query('lantern'),
      kinds: { page: 50 },
      offset: 100,
    });
    expect(third.page?.hits).toHaveLength(20);
    // Every listed hit says where it lives, past 50 too.
    const places = [first, third].flatMap(
      (answer) => answer.page?.hits.map((hit) => hit.place) ?? [],
    );
    expect(new Set(places)).toEqual(new Set(['No project']));
    const ids = [first, second, third].flatMap(
      (answer) => answer.page?.hits.map((hit) => hit.id) ?? [],
    );
    expect(new Set(ids).size).toBe(120);
    expect(second.task).toBeUndefined();
  });

  it('counts up to the cap', async () => {
    const many = Array.from({ length: MAX_SEARCH_TOTAL + 20 }, (_, i) =>
      mailHit(i + 1),
    );
    const found = await runSearch(
      { mail: (_asked, limit) => many.slice(0, limit) },
      { query: query('lantern'), kinds: { mail: 5 }, offset: 0 },
    );
    expect(found.mail?.total).toBe(MAX_SEARCH_TOTAL);
  });

  it('keeps to the kind and project the query names, leaving out kinds with no project', async () => {
    const game = projects.create('Cave Game');
    pages.create(null, 'Lantern room', undefined, game.id);
    pages.create(null, 'Lantern shop');
    tasks.add('Lantern puzzle', { projectId: game.id });
    let mailAsked = false;
    const mail: SearchSources['mail'] = () => {
      mailAsked = true;
      return [];
    };
    const project = { id: game.id, name: 'Cave Game' };
    const kept = await runSearch(sources(mail), {
      query: query('lantern', { project }),
      kinds: { page: 5, task: 5, mail: 5 },
      offset: 0,
    });
    expect(kept.page?.hits.map((hit) => hit.title)).toEqual(['Lantern room']);
    expect(kept.task?.total).toBe(1);
    expect(kept.mail).toBeUndefined();
    expect(mailAsked).toBe(false);
    const tasksOnly = await runSearch(sources(), {
      query: query('lantern', { kind: 'task' }),
      kinds: { page: 5, task: 5, mail: 5 },
      offset: 0,
    });
    expect(Object.keys(tasksOnly).sort()).toEqual(['failed', 'task']);
  });

  it('leaves sites out of a search with a phrase, -word or in:title', async () => {
    let sitesAsked = 0;
    const web: SearchSources['web'] = () => {
      sitesAsked += 1;
      return [];
    };
    await runSearch(
      { web },
      { query: query('lantern'), kinds: { web: 5 }, offset: 0 },
    );
    for (const more of [
      { phrases: ['old lantern'] },
      { excluded: ['shop'] },
      { titleOnly: true },
    ])
      await runSearch(
        { web },
        { query: query('lantern', more), kinds: { web: 5 }, offset: 0 },
      );
    expect(sitesAsked).toBe(1);
  });

  it('names a kind that failed and still answers the others', async () => {
    pages.create(null, 'Lantern');
    const found = await runSearch(
      sources(() => {
        throw new Error('The mail account is locked.');
      }),
      { query: query('lantern'), kinds: { page: 5, mail: 5 }, offset: 0 },
    );
    expect(found.page?.total).toBe(1);
    expect(found.mail).toBeUndefined();
    expect(found.failed).toEqual([
      { kind: 'mail', message: 'The mail account is locked.' },
    ]);
  });

  it('searches every kind it can reach when no kinds are given', async () => {
    pages.create(null, 'Lantern');
    const found = await runSearch(sources(), {
      query: query('lantern'),
      offset: 0,
    });
    expect(Object.keys(found).sort()).toEqual([
      'failed',
      'mail',
      'page',
      'task',
    ]);
  });

  it('gives every source the words in the grammar, the project and the days', () => {
    expect(
      sourceQuery(
        query('lantern', {
          phrases: ['old map'],
          excluded: ['shop'],
          titleOnly: true,
          kind: 'page',
          project: { id: 'p1', name: 'Cave Game' },
          after: { day: '2026-12-01', words: '1 dec' },
        }),
      ),
    ).toEqual({
      text: 'lantern "old map" -shop in:title',
      projectId: 'p1',
      after: new Date('2026-12-01T00:00:00').toISOString(),
    });
  });
});
