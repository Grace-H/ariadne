import { fitsInMessage, MAX_MESSAGE_BYTES } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { Databases } from './databases.ts';

/*
 * Undo that always works or is refused up front (#1405), and two-way
 * relations that agree on both sides after Undo (#1421).
 */

let database: OpenedDatabase;
let pages: PageStore;
let databases: Databases;
let books: string;
let authors: string;
let bookRows: string[];
let authorRows: string[];

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  databases = new Databases(database.db, pages);
  books = pages.create(null, 'Books').id;
  authors = pages.create(null, 'Authors').id;
  pages.setDatabase(books, true);
  pages.setDatabase(authors, true);
  bookRows = ['Dune', 'Emma', 'Ubik'].map(
    (title) => pages.create(books, title).id,
  );
  authorRows = ['Herbert', 'Austen', 'Dick'].map(
    (title) => pages.create(authors, title).id,
  );
});
afterEach(() => {
  pages.flushHistory();
  database.close();
});

const valueIn = (database: string, row: string, property: string) =>
  databases.table(database).rows.find((r) => r.id === row)?.values[property];

function twoWay() {
  const written = databases.rows.addProperty(books, {
    name: 'Written by',
    type: 'relation',
    relation: { to: 'database', databaseId: authors, twoWay: true },
  });
  const partnerId =
    written.options.relation?.to === 'database'
      ? written.options.relation.partnerId
      : undefined;
  const back = databases
    .table(authors)
    .properties.find((p) => p.id === partnerId);
  if (!back) throw new Error('No other side');
  return { written, back };
}

describe('two-way relations through Undo', () => {
  it('brings links written to the surviving side meanwhile onto both sides', () => {
    const { written, back } = twoWay();
    const [dune = '', emma = ''] = bookRows;
    const [herbert = '', austen = ''] = authorRows;
    databases.rows.setValue(dune, written.id, [herbert]);
    const snapshot = databases.properties.delete(written.id);

    // The surviving side is edited while the other is gone.
    databases.rows.setValue(austen, back.id, [emma]);
    databases.properties.restore(snapshot);

    expect(valueIn(books, dune, written.id)).toEqual([herbert]);
    expect(valueIn(authors, herbert, back.id)).toEqual([dune]);
    expect(valueIn(books, emma, written.id)).toEqual([austen]);
    expect(valueIn(authors, austen, back.id)).toEqual([emma]);
  });

  it('shows a link restored from the snapshot on the other side too', () => {
    const { written, back } = twoWay();
    const [dune = ''] = bookRows;
    const [herbert = '', austen = ''] = authorRows;
    databases.rows.setValue(dune, written.id, [herbert, austen]);
    const snapshot = databases.properties.delete(written.id);
    // The surviving side lost one link while the other was gone.
    databases.rows.setValue(austen, back.id, null);
    databases.properties.restore(snapshot);

    expect(valueIn(authors, austen, back.id)).toEqual([dune]);
    expect(valueIn(books, dune, written.id)).toEqual([herbert, austen]);
  });

  it('keeps a trashed row’s link on both sides through delete and restore', () => {
    const { written, back } = twoWay();
    const [dune = ''] = bookRows;
    const [herbert = '', , dick = ''] = authorRows;
    databases.rows.setValue(dune, written.id, [herbert, dick]);
    pages.delete(dick);
    const snapshot = databases.properties.delete(written.id);
    databases.properties.restore(snapshot);
    pages.trash.untrash(dick);

    expect(valueIn(books, dune, written.id)).toEqual([herbert, dick]);
    expect(valueIn(authors, dick, back.id)).toEqual([dune]);
  });

  it('puts a cleared relation back though a trashed target stayed linked', () => {
    const { written } = twoWay();
    const [dune = '', emma = ''] = bookRows;
    const [herbert = '', austen = '', dick = ''] = authorRows;
    databases.rows.setValue(dune, written.id, [herbert, dick]);
    databases.rows.setValue(emma, written.id, [austen]);
    pages.delete(dick);

    const { before } = databases.rows.setMany({
      databaseId: books,
      rowIds: [dune, emma],
      propertyId: written.id,
      value: null,
    });
    expect(valueIn(books, dune, written.id)).toBeUndefined();
    const back = databases.rows.undoSetMany({
      databaseId: books,
      propertyId: written.id,
      value: null,
      before,
    });

    expect(back).toEqual(expect.arrayContaining([dune, emma]));
    expect(back).toHaveLength(2);
    expect(valueIn(books, dune, written.id)).toEqual([herbert]);
    expect(valueIn(books, emma, written.id)).toEqual([austen]);
  });

  it('passes over a relation written since, and a link added meanwhile', () => {
    const { written } = twoWay();
    const [dune = '', emma = ''] = bookRows;
    const [herbert = '', austen = '', dick = ''] = authorRows;
    databases.rows.setValue(dune, written.id, [herbert]);
    databases.rows.setValue(emma, written.id, [austen]);
    const { before } = databases.rows.setMany({
      databaseId: books,
      rowIds: [dune, emma],
      propertyId: written.id,
      value: null,
    });
    databases.rows.setValue(dune, written.id, [dick]);
    const back = databases.rows.undoSetMany({
      databaseId: books,
      propertyId: written.id,
      value: null,
      before,
    });
    expect(back).toEqual([emma]);
    expect(valueIn(books, dune, written.id)).toEqual([dick]);
  });
});

it('measures UTF-8 bytes and the envelope, not characters', () => {
  const half = MAX_MESSAGE_BYTES / 2;
  expect(fitsInMessage('x', 'é'.repeat(half / 2 - 1_000))).toBe(true);
  expect(fitsInMessage('x', 'é'.repeat(half))).toBe(false);
  expect(fitsInMessage('x', 'a'.repeat(MAX_MESSAGE_BYTES - 100))).toBe(false);
});
