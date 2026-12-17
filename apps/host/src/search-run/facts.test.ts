import type { MailSearchHit, SearchQuery } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ShortcutStore } from '../shortcuts.ts';
import { TaskStore } from '../tasks/store.ts';
import { searchFactsOf } from './facts.ts';
import { runSearch } from './run.ts';
import { searchSources, type SearchSources } from './sources.ts';

let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
});
afterEach(() => database.close());

const query = (more: Partial<SearchQuery>): SearchQuery => ({
  words: 'lantern',
  phrases: [],
  excluded: [],
  titleOnly: false,
  ...more,
});

const sql = (text: string, ...args: string[]) =>
  database.db.$client.prepare(text).run(...args);

const mail = (id: number, name: string, seen: boolean): MailSearchHit => ({
  id,
  folder: 'inbox',
  from: { name, address: `${name.toLowerCase()}@example.com` },
  subject: `Lantern ${id}`,
  date: '2026-12-10T09:00:00.000Z',
  seen,
  snippet: '',
  place: null,
});

function sources(): SearchSources {
  return {
    ...searchSources({ pages, tasks }),
    mail: () => [mail(1, 'Ada', true), mail(2, 'Test User', false)],
  };
}

/** Runs `more` over every kind, and names what each kind answered. */
async function titlesFor(more: Partial<SearchQuery>) {
  const kinds = { page: 20, task: 20, mail: 20 };
  const found = await runSearch(
    sources(),
    { query: query(more), kinds, offset: 0 },
    {},
    searchFactsOf(database.db),
  );
  return {
    page: found.page?.hits.map((hit) => hit.title),
    task: found.task?.hits.map((hit) => hit.title),
    mail: found.mail?.hits.map((hit) => hit.subject),
    totals: [found.page?.total, found.task?.total, found.mail?.total],
  };
}

describe('search filters on facts', () => {
  it('keeps tasks by status and priority, and no other kind', async () => {
    const a = tasks.add('Lantern one', { priority: 'high' });
    tasks.add('Lantern two', { priority: 'low' });
    pages.create(null, 'Lantern page');
    sql("UPDATE tasks SET status = 'doing' WHERE id = ?", a.id);
    const doing = await titlesFor({ status: 'doing' });
    expect(doing.task).toEqual(['Lantern one']);
    expect(doing.page).toBeUndefined();
    expect(doing.mail).toBeUndefined();
    expect((await titlesFor({ priority: 'low' })).task).toEqual([
      'Lantern two',
    ]);
    expect(
      (await titlesFor({ status: 'doing', priority: 'low' })).task,
    ).toEqual([]);
  });

  it('is:open and is:done split tasks by whether they are done', async () => {
    const done = tasks.add('Lantern done');
    tasks.add('Lantern open');
    sql("UPDATE tasks SET status = 'done' WHERE id = ?", done.id);
    expect((await titlesFor({ is: ['open'] })).task).toEqual(['Lantern open']);
    expect((await titlesFor({ is: ['done'] })).task).toEqual(['Lantern done']);
  });

  it('is:starred keeps starred pages and tasks, is:archived archived ones', async () => {
    const star = new ShortcutStore(database.db);
    const page = pages.create(null, 'Lantern starred');
    pages.create(null, 'Lantern plain');
    const task = tasks.add('Lantern task starred');
    tasks.add('Lantern task plain');
    star.star({ kind: 'page', id: page.id }, true);
    star.star({ kind: 'task', id: task.id }, true);
    const starred = await titlesFor({ is: ['starred'] });
    expect(starred.page).toEqual(['Lantern starred']);
    expect(starred.task).toEqual(['Lantern task starred']);
    expect(starred.mail).toBeUndefined();
    sql('UPDATE pages SET archived_at = ? WHERE id = ?', '2026-12-01', page.id);
    expect((await titlesFor({ is: ['archived'] })).page).toEqual([
      'Lantern starred',
    ]);
    expect((await titlesFor({ is: ['archived'] })).mail).toBeUndefined();
  });

  it('keeps mail by sender, and by whether it is unread', async () => {
    expect((await titlesFor({ from: 'test-user' })).mail).toEqual(['Lantern 2']);
    expect((await titlesFor({ from: 'example.com' })).mail).toHaveLength(2);
    expect((await titlesFor({ is: ['unread'] })).mail).toEqual(['Lantern 2']);
    expect((await titlesFor({ from: 'test-user' })).task).toBeUndefined();
  });

  it('created: keeps what was made on that day or later', async () => {
    const old = pages.create(null, 'Lantern old');
    pages.create(null, 'Lantern new');
    sql(
      'UPDATE pages SET created_at = ? WHERE id = ?',
      '2026-01-01T09:00:00.000Z',
      old.id,
    );
    const found = await titlesFor({
      created: { day: '2026-06-01', words: 'jun 1' },
    });
    expect(found.page).toEqual(['Lantern new']);
    // Mail made on 10 December is later than 1 June.
    expect(found.mail).toHaveLength(2);
    expect(
      (await titlesFor({ created: { day: '2026-12-11', words: 'dec 11' } }))
        .mail,
    ).toEqual([]);
  });

  it('counts only the hits that hold the filter', async () => {
    tasks.add('Lantern a', { priority: 'high' });
    tasks.add('Lantern b', { priority: 'high' });
    tasks.add('Lantern c');
    expect((await titlesFor({ priority: 'high' })).totals).toEqual([
      undefined,
      2,
      undefined,
    ]);
  });
});
