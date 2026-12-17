import type { SearchQuery } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { searchedKinds } from './searched-kinds.ts';

const query = (more: Partial<SearchQuery> = {}): SearchQuery => ({
  words: 'lantern',
  phrases: [],
  excluded: [],
  titleOnly: false,
  ...more,
});

const every = { page: 20, task: 5, chat: 5, run: 5, mail: 5, event: 5, web: 5 };

describe('searchedKinds', () => {
  it('searches every kind asked for, in one order', () => {
    expect(searchedKinds(query(), { web: 5, page: 20 })).toEqual([
      ['page', 20],
      ['web', 5],
    ]);
  });

  it('keeps to the kind the query names, and to none for files or tabs', () => {
    expect(searchedKinds(query({ kind: 'mail' }), every)).toEqual([
      ['mail', 5],
    ]);
    expect(searchedKinds(query({ kind: 'tab' }), every)).toEqual([]);
  });

  it('leaves out mail, events and sites under a project, never its chats', () => {
    const project = { id: 'p1', name: 'Cave Game' };
    expect(
      searchedKinds(query({ project }), every).map(([kind]) => kind),
    ).toEqual(['page', 'task', 'chat', 'run']);
    expect(searchedKinds(query({ project, kind: 'event' }), every)).toEqual([]);
  });

  it('leaves out sites beside a phrase, -word or in:title', () => {
    for (const more of [
      { phrases: ['old map'] },
      { excluded: ['shop'] },
      { titleOnly: true },
    ])
      expect(
        searchedKinds(query(more), every).map(([kind]) => kind),
      ).not.toContain('web');
  });
});

describe('searchedKinds with status, priority, sender, creation day and state', () => {
  const kinds = (more: Partial<SearchQuery>) =>
    searchedKinds(query(more), every).map(([kind]) => kind);

  it('keeps tasks for status and priority, mail for a sender', () => {
    expect(kinds({ status: 'doing' })).toEqual(['task']);
    expect(kinds({ priority: 'high' })).toEqual(['task']);
    expect(kinds({ from: 'ada' })).toEqual(['mail']);
  });

  it('keeps the kinds each state is true of, all of them for a creation day but events and sites', () => {
    expect(kinds({ is: ['open'] })).toEqual(['task']);
    expect(kinds({ is: ['starred'] })).toEqual(['page', 'task', 'chat']);
    expect(kinds({ is: ['archived'] })).toEqual(['page', 'task']);
    expect(kinds({ is: ['unread'] })).toEqual(['mail']);
    expect(kinds({ created: { day: '2026-12-01', words: 'dec 1' } })).toEqual([
      'page',
      'task',
      'chat',
      'run',
      'mail',
    ]);
  });

  it('keeps only kinds that hold every state', () => {
    expect(kinds({ is: ['starred', 'archived'] })).toEqual(['page', 'task']);
    expect(kinds({ is: ['open', 'unread'] })).toEqual([]);
    expect(kinds({ status: 'todo', from: 'ada' })).toEqual([]);
  });
});
