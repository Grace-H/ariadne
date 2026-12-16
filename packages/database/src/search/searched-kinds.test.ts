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
