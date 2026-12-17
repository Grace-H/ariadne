import { describe, expect, it } from 'vitest';
import {
  chipLabel,
  filterSuggestions,
  leftOutLine,
  narrowedEmptyText,
} from './filter-words.ts';

// Friday 11 December 2026.
const now = new Date(2026, 11, 11, 9, 0);
const projects = [
  { id: 'p-cave', name: 'Cave Game' },
  { id: 'p-garden', name: 'Garden' },
];

describe('chipLabel', () => {
  it('names each filter in plain words', () => {
    const filters = {
      kind: 'chat' as const,
      project: projects[0]!,
      after: { day: '2026-12-10', words: 'yesterday' },
      before: { day: '2025-12-14', words: '14 dec 2025' },
    };
    expect(chipLabel('kind', filters, now)).toBe('Chats');
    expect(chipLabel('project', filters, now)).toBe('#Cave Game');
    expect(chipLabel('after', filters, now)).toBe('From yesterday');
    // The day's words follow the system's language: Dec 14, 2025 or 14 Dec 2025.
    expect(chipLabel('before', filters, now)).toMatch(
      /^Before (Dec 14, 2025|14 Dec 2025)$/,
    );
  });
});

describe('filterSuggestions', () => {
  const offered = (text: string) =>
    filterSuggestions(text, { projects, now }).map((offer) => offer.label);

  it('offers no kinds: they are the window’s tabs', () => {
    expect(offered('')).toEqual([]);
    expect(offered('plan')).toEqual([]);
  });

  it('offers projects by any word of their name after #', () => {
    expect(offered('plan #ga')).toEqual(['#Cave Game', '#Garden']);
    expect(offered('plan #gar')).toEqual(['#Garden']);
    // A name of several words, still being typed.
    expect(offered('plan #cave g')).toEqual(['#Cave Game']);
    expect(offered('plan #cave x')).toEqual([]);
    expect(offered('#nothing')).toEqual([]);
    const [first] = filterSuggestions('plan #gar', { projects, now });
    expect(first).toMatchObject({
      filters: { project: { id: 'p-garden' } },
      from: 5,
    });
  });

  it('offers days after after: and before:', () => {
    const days = (text: string) =>
      filterSuggestions(text, { projects, now }).map(
        (offer) => offer.filters?.after?.day ?? offer.filters?.before?.day,
      );
    expect(offered('after:').slice(0, 3)).toEqual([
      'Today',
      'Yesterday',
      'This week',
    ]);
    expect(days('after:')).toEqual([
      '2026-12-11',
      '2026-12-10',
      '2026-12-07',
      '2026-11-30',
      '2026-12-01',
      '2026-11-01',
    ]);
    expect(days('before:la')).toEqual(['2026-11-30', '2026-11-01']);
    expect(offered('before:la')).toHaveLength(2);
  });
});

describe('narrowedEmptyText', () => {
  const text = (words: string, filters: object, hasFolders = true) =>
    narrowedEmptyText({ words, filters }, { hasFolders });

  it('says why files, mail, chats and sites can find nothing', () => {
    expect(text('spawn', { kind: 'file' }, false)).toMatch(
      /^No matching PDF attachments/,
    );
    expect(text('sp', { kind: 'file' })).toBe(
      'Type at least 3 letters to search inside files.',
    );
    expect(
      text('spawn', { kind: 'file', after: { day: '2026-12-01', words: '' } }),
    ).toMatch(/^Lines in files have no date/);
    expect(text('ann', { kind: 'mail', project: projects[0] })).toBe(
      'Mail has no project. Remove the project filter to find them.',
    );
    expect(text('', { kind: 'web' })).toMatch(/^Type words to find sites/);
    expect(text('plan', { kind: 'page' })).toBeUndefined();
  });
});

describe('the new filters (#1697)', () => {
  const offers = (text: string) =>
    filterSuggestions(text, { projects, now }).map((offer) => offer.label);

  it('names status, priority, sender, creation day and state on their chips', () => {
    const filters = {
      status: 'doing' as const,
      priority: 'urgent' as const,
      from: 'Ada',
      created: { day: '2026-12-10', words: 'yesterday' },
      is: ['open' as const, 'starred' as const],
    };
    expect(chipLabel('status', filters, now)).toBe('Status: In progress');
    expect(chipLabel('priority', filters, now)).toBe('Priority: Urgent');
    expect(chipLabel('from', filters, now)).toBe('From Ada');
    expect(chipLabel('created', filters, now)).toBe('Created from yesterday');
    expect(chipLabel('is', filters, now)).toBe('Open · Starred');
  });

  it('offers the names of filters as their first letters are typed', () => {
    expect(offers('plan st')).toEqual(['status:']);
    expect(offers('pri')).toEqual(['priority:']);
    expect(offers('is')).toEqual(['is:']);
    expect(offers('cr')).toEqual(['created:']);
    expect(offers('be')).toEqual(['before:']);
    // One letter is too little to offer, and a word with nothing like it has none.
    expect(offers('s')).toEqual([]);
    expect(offers('plan')).toEqual([]);
    const [first] = filterSuggestions('plan st', { projects, now });
    expect(first).toMatchObject({ text: 'status:', from: 5 });
  });

  it('offers the values after status:, priority:, is: and created:', () => {
    expect(offers('status:')).toEqual(['To do', 'In progress', 'Done']);
    expect(offers('status:do')).toEqual(['In progress', 'Done']);
    expect(offers('priority:u')).toEqual(['Urgent']);
    expect(offers('is:')).toEqual([
      'Open',
      'Done',
      'Starred',
      'Archived',
      'Unread',
    ]);
    expect(offers('is:un')).toEqual(['Unread']);
    expect(offers('created:')[0]).toBe('Today');
    const [first] = filterSuggestions('x status:do', { projects, now });
    expect(first).toMatchObject({ filters: { status: 'doing' }, from: 2 });
    expect(offers('from:a')).toEqual([]);
  });

  it('lists every filter you can type for ? in an empty box', () => {
    const every = offers('?');
    expect(every).toEqual(
      expect.arrayContaining([
        'page:',
        '#',
        'status:',
        'priority:',
        'from:',
        'is:',
        'created:',
        'after:',
        'before:',
        'in:title',
        '"…"',
        '-word',
      ]),
    );
    expect(offers('plan ?')).toEqual([]);
  });

  it('says which kinds a filter leaves out', () => {
    expect(leftOutLine({})).toBeUndefined();
    expect(leftOutLine({ status: 'todo' })).toBe(
      'Status applies to tasks only, so other kinds are left out.',
    );
    expect(leftOutLine({ status: 'todo', priority: 'low' })).toBe(
      'Status and Priority apply to tasks only, so other kinds are left out.',
    );
    expect(leftOutLine({ is: ['starred'] })).toBe(
      'Starred applies to pages, tasks and chats only, so other kinds are left out.',
    );
    expect(leftOutLine({ from: 'ada', status: 'todo' })).toContain(
      'nothing can match both',
    );
  });

  it('says why a kind finds nothing for a filter it lacks', () => {
    const empty = (kind: 'page' | 'mail' | 'tab' | 'task', filters = {}) =>
      narrowedEmptyText(
        { words: 'x', filters: { kind, ...filters } },
        { hasFolders: false },
      );
    expect(empty('page', { status: 'done' })).toBe(
      'Pages have no status. Remove the status filter to find them.',
    );
    expect(empty('mail', { priority: 'low' })).toBe(
      'Mail have no priority. Remove the priority filter to find them.',
    );
    expect(empty('task', { from: 'ada' })).toBe(
      'Tasks have no sender. Remove the sender filter to find them.',
    );
    expect(empty('page', { is: ['unread'] })).toBe(
      "Pages can't be unread. Remove the unread filter to find them.",
    );
    expect(empty('tab', { is: ['open'] })).toContain("Open tabs can't be open");
    expect(empty('task', { status: 'done' })).toBeUndefined();
    expect(
      narrowedEmptyText(
        { words: 'x', filters: { status: 'done' } },
        { hasFolders: false },
      ),
    ).toBe(
      'Nothing found. Status applies to tasks only, so other kinds are left out.',
    );
  });
});
