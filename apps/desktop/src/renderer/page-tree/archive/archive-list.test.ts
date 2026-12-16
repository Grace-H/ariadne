import type { Page } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { archiveEntries, archiveMeta } from './archive-list.ts';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const page = (n: number, more: Partial<Page> = {}): Page => ({
  id: id(n),
  parentId: null,
  title: `Page ${n}`,
  icon: '',
  position: n,
  isTemplate: false,
  isDatabase: false,
  projectId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  archivedAt: null,
  ...more,
});
const archived = (n: number, at: string, more: Partial<Page> = {}) =>
  page(n, { archivedAt: at, ...more });

describe('archiveEntries', () => {
  it('lists the pages archived themselves, newest first, counting what is inside', () => {
    const pages = [
      page(1),
      archived(2, '2026-12-10T10:00:00.000Z'),
      archived(3, '2026-12-10T10:00:00.000Z', { parentId: id(2) }),
      archived(4, '2026-12-10T10:00:00.000Z', { parentId: id(3) }),
      archived(5, '2026-12-12T10:00:00.000Z'),
    ];
    expect(
      archiveEntries(pages, undefined, []).map((e) => [e.page.id, e.inside]),
    ).toEqual([
      [id(5), 0],
      [id(2), 2],
    ]);
  });

  it('keeps to the chosen project', () => {
    const pages = [
      archived(1, '2026-12-10T10:00:00.000Z', { projectId: id(90) }),
      archived(2, '2026-12-10T10:00:00.000Z'),
    ];
    expect(archiveEntries(pages, id(90), []).map((e) => e.page.id)).toEqual([
      id(1),
    ]);
  });

  it('lists a subpage restored from below an archived page on its own', () => {
    const pages = [
      archived(1, '2026-12-10T10:00:00.000Z'),
      archived(2, '2026-12-11T10:00:00.000Z', { parentId: id(1) }),
    ];
    // Archived earlier on its own and its parent since: both are above it.
    expect(archiveEntries(pages, undefined, []).map((e) => e.page.id)).toEqual([
      id(1),
    ]);
  });
});

describe('archiveMeta', () => {
  it('names what is inside, the project and the day', () => {
    const entry = { page: archived(1, '2026-12-10T10:00:00.000Z'), inside: 1 };
    expect(archiveMeta(entry, 'Loom')).toBe(
      'With 1 subpage · From Loom · Archived Dec 10',
    );
    expect(archiveMeta({ ...entry, inside: 0 }, undefined)).toBe(
      'Archived Dec 10',
    );
    expect(archiveMeta({ ...entry, inside: 3 }, undefined)).toBe(
      'With 3 subpages · Archived Dec 10',
    );
  });
});
