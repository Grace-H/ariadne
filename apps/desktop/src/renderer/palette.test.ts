import { MATCH_END, MATCH_START, type Page } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import type { Command } from './commands/registry.ts';
import {
  mailHit,
  commandHits,
  commandQuery,
  MAX_COMMAND_HITS,
  wantsMeaning,
  withCommandHits,
  pageHit,
  recentPages,
  MAX_HITS,
  type PaletteHit,
  withMeaningHits,
  taskHit,
} from './palette-hits.ts';
import { snippetParts } from './palette-rows.ts';

describe('mailHit', () => {
  const hit = {
    id: 4,
    folder: 'folder:2' as const,
    from: { name: 'Ann', address: 'ann@example.com' },
    subject: 'Plans',
    date: '2026-12-10T09:00:00.000Z',
    seen: true,
    snippet: 'Ann',
  };

  it('keeps the full folder for the second line, including Inbox', () => {
    expect(mailHit({ ...hit, place: null, folder: 'inbox' }).place).toBe(
      'Inbox',
    );
    const place = 'x'.repeat(100);
    expect(mailHit({ ...hit, place })).toMatchObject({ tag: 'Mail', place });
  });
});

describe('snippetParts', () => {
  it('splits matched words from plain text', () => {
    expect(
      snippetParts(`…about ${MATCH_START}weaving${MATCH_END} threads`),
    ).toEqual([
      { text: '…about ', match: false },
      { text: 'weaving', match: true },
      { text: ' threads', match: false },
    ]);
  });

  it('keeps markup as text', () => {
    expect(snippetParts('<img src=x onerror=alert(1)>')).toEqual([
      { text: '<img src=x onerror=alert(1)>', match: false },
    ]);
  });
});

describe('recentPages', () => {
  const page = (id: string, updatedAt: string): Page => ({
    id,
    parentId: null,
    title: id,
    position: 0,
    isTemplate: false,
    isDatabase: false,
    archivedAt: null,
    icon: '',
    projectId: null,
    createdAt: updatedAt,
    updatedAt,
  });

  it('lists the most recently edited pages first', () => {
    const pages = [
      page('a', '2026-12-01T00:00:00.000Z'),
      page('b', '2026-12-03T00:00:00.000Z'),
      page('c', '2026-12-02T00:00:00.000Z'),
    ];
    expect(recentPages(pages, 2).map((p) => p.id)).toEqual(['b', 'c']);
  });
});

describe('taskHit', () => {
  it('keeps the key, status and when the task last changed', () => {
    const id = '00000000-0000-4000-8000-000000000003';
    const updatedAt = '2026-12-01T10:00:00.000Z';
    expect(
      taskHit({
        id,
        key: 'T-3',
        title: 'Write the intro',
        status: 'todo',
        updatedAt,
      }),
    ).toEqual({
      kind: 'task',
      id,
      title: 'Write the intro',
      snippet: '',
      key: 'T-3',
      status: 'todo',
      date: updatedAt,
    });
  });
});

describe('withMeaningHits', () => {
  const words = pageHit({ id: 'p1', title: 'Waves', snippet: '' });

  it('adds meaning matches after word matches, marked as related', () => {
    expect(
      withMeaningHits(
        [words],
        [
          {
            kind: 'page',
            id: 'p2',
            title: 'Combat',
            snippet: 'Spawns',
            score: 0.4,
          },
          {
            kind: 'task',
            id: 't1',
            key: 'T-4',
            title: 'Boss',
            snippet: '',
            score: 0.3,
          },
        ],
      ),
    ).toEqual([
      words,
      {
        kind: 'page',
        id: 'p2',
        title: 'Combat',
        snippet: 'Spawns',
        related: true,
      },
      {
        kind: 'task',
        id: 't1',
        key: 'T-4',
        title: 'Boss',
        snippet: '',
        related: true,
      },
    ]);
  });

  it('leaves out what the words already found', () => {
    expect(
      withMeaningHits(
        [words],
        [{ kind: 'page', id: 'p1', title: 'Waves', snippet: 'x', score: 0.9 }],
      ),
    ).toEqual([words]);
  });

  it('keeps every word match but caps the related ones', () => {
    const many = Array.from({ length: MAX_HITS }, (_, i) =>
      pageHit({ id: `w${i}`, title: '', snippet: '' }),
    );
    const meaning = [
      { kind: 'page' as const, id: 'm', title: '', snippet: '', score: 0.5 },
    ];
    expect(withMeaningHits(many, meaning)).toHaveLength(MAX_HITS);
    expect(withMeaningHits([], meaning)).toHaveLength(1);
  });
});

describe('commands in the palette', () => {
  const command = (title: string, extra: Partial<Command> = {}): Command => ({
    id: title,
    title,
    run: () => {},
    ...extra,
  });
  const commands = [
    command('New page'),
    command('New task', { keywords: ['create'] }),
    command('Open Today', { key: 'd' }),
    command('Switch to dark theme'),
  ];
  const page = pageHit({ id: 'p', title: 'New task ideas', snippet: '' });

  it('reads the text after a leading > as a command query', () => {
    expect(commandQuery('> dark')).toBe(' dark');
    expect(commandQuery('  >')).toBe('');
    expect(commandQuery('dark')).toBeUndefined();
    expect(wantsMeaning('> dark theme')).toBe(false);
  });

  it('lists only commands after >, title matches first, with their keys', () => {
    expect(
      commandHits('', commands, false).map((hit) => hit.title),
    ).toHaveLength(4);
    expect(commandHits('o', commands, false)).toEqual([
      {
        kind: 'command',
        id: 'Open Today',
        title: 'Open Today',
        snippet: '',
        shortcut: 'Ctrl D',
      },
    ]);
    expect(commandHits('dark', commands, true).map((hit) => hit.title)).toEqual(
      ['Switch to dark theme'],
    );
  });

  it('puts title matches before search results and word matches after', () => {
    const titles = (query: string) =>
      withCommandHits(query, commands, [page], false).map((hit) => hit.title);
    expect(titles('new task')).toEqual(['New task', 'New task ideas']);
    expect(titles('new')).toEqual(['New page', 'New task', 'New task ideas']);
    expect(titles('create')).toEqual(['New task ideas', 'New task']);
    expect(titles('dark')).toEqual(['New task ideas', 'Switch to dark theme']);
  });

  it('lists no commands for one letter, and only a few for many matches', () => {
    expect(withCommandHits('n', commands, [page], false)).toEqual([page]);
    const many = Array.from({ length: 6 }, (_, i) => command(`New thing ${i}`));
    const hits = withCommandHits('new', many, [], false);
    expect(hits).toHaveLength(MAX_COMMAND_HITS);
  });
});

describe('file lines and related matches', () => {
  const word = (id: string): PaletteHit =>
    pageHit({ id, title: id, snippet: '' });
  const file = (id: string): PaletteHit => ({
    kind: 'file',
    id,
    title: id,
    snippet: '',
  });
  const related = {
    kind: 'page' as const,
    id: 'r',
    title: 'r',
    snippet: '',
    score: 1,
  };

  it('lists the same rows whichever arrives first, even with many word matches', () => {
    const words = Array.from({ length: 18 }, (_, i) => word(`w${i}`));
    const files = [file('a'), file('b'), file('c')];
    const filesFirst = withMeaningHits([...words, ...files], [related]);
    const relatedFirst = [...withMeaningHits(words, [related]), ...files];
    const ids = (hits: PaletteHit[]) => hits.map((hit) => hit.id).sort();
    expect(ids(filesFirst)).toEqual(ids(relatedFirst));
    expect(filesFirst.some((hit) => hit.id === 'r')).toBe(true);
  });
});
