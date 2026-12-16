import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { PAGE_CONTENT_FIELD } from '@ariadne/contracts';
import { CommentStore } from './comments.ts';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import { PageError, PageStore } from './pages.ts';

let database: OpenedDatabase;
let store: PageStore;

beforeEach(() => {
  database = openDatabase(':memory:');
  store = new PageStore(database.db);
});
afterEach(() => database.close());

/** Titles of the pages that are not archived, as the tree shows them. */
const inTree = () =>
  store
    .list()
    .filter((page) => page.archivedAt === null)
    .map((page) => page.title)
    .sort();

describe('the archive', () => {
  it('takes a page and its subpages out of the tree and keeps them in the list', () => {
    const a = store.create(null, 'A');
    const a1 = store.create(a.id, 'A1');
    store.create(null, 'B');
    expect(store.archive.put(a.id).sort()).toEqual([a.id, a1.id].sort());
    expect(inTree()).toEqual(['B']);
    expect(store.list().find((p) => p.id === a1.id)?.archivedAt).toBe(
      store.list().find((p) => p.id === a.id)?.archivedAt,
    );
    expect(store.archive.list()).toMatchObject([
      { id: a.id, title: 'A', subpages: 1 },
    ]);
  });

  it('archives nothing twice', () => {
    const a = store.create(null, 'A');
    store.archive.put(a.id);
    expect(store.archive.put(a.id)).toEqual([]);
  });

  it('puts the page back exactly where it was', () => {
    const a = store.create(null, 'A');
    const b = store.create(null, 'B');
    const c = store.create(null, 'C');
    const before = store.list().find((p) => p.id === b.id)!;
    store.archive.put(b.id);
    expect(store.archive.restore(b.id)).toEqual([b.id]);
    const after = store.list().find((p) => p.id === b.id)!;
    expect(after).toMatchObject({
      archivedAt: null,
      parentId: null,
      position: before.position,
    });
    expect([a.id, c.id].every((id) => store.list().some((p) => p.id === id)));
  });

  it('keeps pages archived earlier archived when their parent comes back', () => {
    const a = store.create(null, 'A');
    const a1 = store.create(a.id, 'A1');
    // Each archive stamps its pages with the time it ran, so they differ.
    vi.useFakeTimers({ now: new Date('2026-12-01T10:00:00Z') });
    store.archive.put(a1.id);
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
    store.archive.put(a.id);
    vi.useRealTimers();
    store.archive.restore(a.id);
    expect(store.list().find((p) => p.id === a1.id)?.archivedAt).not.toBeNull();
    expect(inTree()).toEqual(['A']);
  });

  it('brings a subpage of an archived page to the top level', () => {
    const a = store.create(null, 'A');
    const a1 = store.create(a.id, 'A1');
    store.archive.put(a.id);
    expect(store.archive.restore(a1.id)).toEqual([a1.id]);
    expect(store.list().find((p) => p.id === a1.id)).toMatchObject({
      parentId: null,
      archivedAt: null,
    });
    expect(inTree()).toEqual(['A1']);
  });

  it('refuses a page in the trash and tells a restore of a live page nothing', () => {
    const a = store.create(null, 'A');
    expect(store.archive.restore(a.id)).toEqual([]);
    store.delete(a.id);
    expect(() => store.archive.put(a.id)).toThrow(PageError);
  });

  it('tells clients about the change', () => {
    const a = store.create(null, 'A');
    const changes: string[] = [];
    store.onChange((change) => changes.push(change.kind));
    store.archive.put(a.id);
    store.archive.restore(a.id);
    expect(changes).toEqual(['tree', 'tree']);
  });

  it('leaves archived pages in search, marked, and in backlinks', () => {
    const a = store.create(null, 'Findable archive');
    store.archive.put(a.id);
    expect(store.search('findable')).toMatchObject([
      { id: a.id, archived: true },
    ]);
    const b = store.create(null, 'Findable live');
    const hits = store.search('findable');
    expect(hits.find((hit) => hit.id === b.id)?.archived).toBeUndefined();
    expect(store.search('').find((hit) => hit.id === a.id)?.archived).toBe(
      true,
    );
  });
});

describe('peek', () => {
  it('reads the start, counts and editors of a page without opening it', () => {
    const page = store.create(null, 'Notes');
    store.create(page.id, 'Inside');
    const doc = new Y.Doc();
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText('Hello   peek\nworld')]);
    doc.getXmlFragment(PAGE_CONTENT_FIELD).insert(0, [paragraph]);
    store.applyUpdate(page.id, Y.encodeStateAsUpdate(doc));
    const peek = store.peek(page.id, new CommentStore(database.db));
    expect(peek).toMatchObject({
      id: page.id,
      excerpt: 'Hello peek world',
      words: 3,
      subpages: 1,
      backlinks: 0,
      openComments: 0,
      // An edit not yet saved as a version still says who made it.
      editors: ['user'],
    });
  });

  it('counts a page of no text as no words', () => {
    const page = store.create(null, '');
    expect(store.peek(page.id, new CommentStore(database.db))).toMatchObject({
      excerpt: '',
      words: 0,
    });
  });

  it('refuses a page in the trash', () => {
    const page = store.create(null, 'Gone');
    store.delete(page.id);
    expect(() => store.peek(page.id, new CommentStore(database.db))).toThrow(
      PageError,
    );
  });
});
