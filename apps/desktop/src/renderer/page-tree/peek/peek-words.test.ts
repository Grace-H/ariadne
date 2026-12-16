import type { PagePeek } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { peekWords } from './peek-words.ts';

const peek = (more: Partial<PagePeek> = {}): PagePeek => ({
  id: '00000000-0000-4000-8000-000000000001',
  excerpt: 'The start of the page.',
  words: 1204,
  subpages: 0,
  backlinks: 0,
  openComments: 0,
  editors: [],
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-16T09:55:00.000Z',
  ...more,
});
const now = new Date('2026-12-16T10:00:00.000Z');

describe('peekWords', () => {
  it('says the start, who changed the page, when, and the counts that are not zero', () => {
    const words = peekWords(
      peek({
        editors: ['user', 'ai', 'agent'],
        subpages: 3,
        backlinks: 1,
        openComments: 2,
      }),
      now,
    );
    expect(words).toEqual({
      excerpt: 'The start of the page.',
      empty: false,
      people: 'Changed by you, the assistant and an agent · Edited 5 min ago',
      counts: '1,204 words · 3 subpages · 1 backlink · 2 open comments',
    });
  });

  it('leaves out the editors of a page nobody saved a change of, and zero counts', () => {
    expect(peekWords(peek(), now)).toMatchObject({
      people: 'Edited 5 min ago',
      counts: '1,204 words',
    });
  });

  it('says a page has no text rather than showing nothing', () => {
    expect(peekWords(peek({ excerpt: '', words: 0 }), now)).toMatchObject({
      excerpt: 'No text yet.',
      empty: true,
      counts: '0 words',
    });
  });

  it('marks a cut start with an ellipsis', () => {
    const long = 'x'.repeat(320);
    expect(peekWords(peek({ excerpt: long }), now).excerpt).toBe(`${long}…`);
  });

  it('names one editor alone', () => {
    expect(peekWords(peek({ editors: ['agent'] }), now).people).toMatch(
      /^Changed by an agent ·/,
    );
  });
});
