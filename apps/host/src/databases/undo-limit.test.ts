import { fitsInMessage } from '@ariadne/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { Databases } from './databases.ts';

describe('Undo that would not fit one message', () => {
  // One database of 4,300 rows with 2,000 bytes each is built once: it is
  // the slow part, and the tests change it only after their refusals.
  let big: OpenedDatabase;
  let bigPages: PageStore;
  let store: Databases;
  let base: string;
  let note: string;
  let ids: string[];

  beforeAll(() => {
    big = openDatabase(':memory:');
    bigPages = new PageStore(big.db);
    store = new Databases(big.db, bigPages);
    base = bigPages.create(null, 'Bulky').id;
    bigPages.setDatabase(base, true);
    note = store.rows.addProperty(base, { name: 'Note', type: 'text' }).id;
    ids = Array.from(
      { length: 4_300 },
      (_, at) => bigPages.create(base, `r${at}`).id,
    );
    store.rows.setValues(
      ids.map((rowId) => ({ rowId, values: { [note]: 'é'.repeat(1_000) } })),
    );
  }, 120_000);
  afterAll(() => {
    bigPages.flushHistory();
    big.close();
  }, 60_000);

  const stored = () =>
    store.table(base).rows.filter((r) => r.values[note] !== undefined).length;

  it('refuses to delete a column whose Undo is over the limit, changing nothing', () => {
    expect(() => store.properties.delete(note)).toThrow('too much to undo');
    expect(stored()).toBe(4_300);
  });

  it('refuses a retype whose Undo is over the limit, changing nothing', () => {
    expect(() => store.properties.change(note, { type: 'url' })).toThrow(
      'too much to undo',
    );
    expect(store.table(base).properties.find((p) => p.id === note)?.type).toBe(
      'text',
    );
    expect(stored()).toBe(4_300);
  });

  it('refuses a bulk set whose Undo is over the limit, changing nothing', () => {
    expect(() =>
      store.rows.setMany({
        databaseId: base,
        rowIds: ids,
        propertyId: note,
        value: null,
      }),
    ).toThrow('too much to undo');
    expect(stored()).toBe(4_300);
  });

  it('does a bulk set and a delete just under the limit, each Undo in one message', () => {
    const { before } = store.rows.setMany({
      databaseId: base,
      rowIds: ids.slice(0, 400),
      propertyId: note,
      value: null,
    });
    const undo = { databaseId: base, propertyId: note, value: null, before };
    expect(fitsInMessage('databases.undoSetMany', undo)).toBe(true);
    expect(store.rows.undoSetMany(undo)).toHaveLength(400);
    // Now 3,900 rows hold values: the column's Undo still fits.
    store.rows.setMany({
      databaseId: base,
      rowIds: ids.slice(0, 400),
      propertyId: note,
      value: null,
    });
    const snapshot = store.properties.delete(note);
    expect(fitsInMessage('databases.restoreProperty', { snapshot })).toBe(true);
    store.properties.restore(snapshot);
    expect(stored()).toBe(3_900);
  }, 60_000);
});
