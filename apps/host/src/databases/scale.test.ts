import { MAX_WORKED_OUT_TASKS } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { typicalMs } from '../../../../test-fixtures/timing.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import { Databases } from './databases.ts';
import type { DatabaseChange } from './properties.ts';

let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;
let databases: Databases;

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  databases = new Databases(database.db, pages, tasks);
});
afterEach(() => {
  pages.flushHistory();
  database.close();
});

function table(title: string) {
  const id = pages.create(null, title).id;
  pages.setDatabase(id, true);
  return id;
}

/**
 * Making the 2,000 rows and linking them takes about 2.5 s alone, before
 * anything is timed, and a CI runner busy with the other checks is 3 to 5
 * times slower: the default 15 s timed it out on two PRs in a row (#1145).
 */
const AT_SCALE_TIMEOUT_MS = 30_000;

describe('relations at scale', () => {
  it(
    'reads and links 2,000 rows two-way within budget',
    () => {
      const books = table('Books');
      const authors = table('Authors');
      const herbert = pages.create(authors, 'Herbert').id;
      const austen = pages.create(authors, 'Austen').id;
      const written = databases.rows.addProperty(books, {
        name: 'Written by',
        type: 'relation',
        relation: { to: 'database', databaseId: authors, twoWay: true },
      });
      const many = databases.addRows(
        books,
        Array.from({ length: 2_000 }, (_, at) => ({
          title: `Book ${at}`,
          values: {},
          blocks: [],
        })),
        undefined,
      );
      const [back] = databases.table(authors).properties;
      if (!back) throw new Error('No other side');
      // Every book links Herbert: his side lists all 2,000.
      databases.rows.setMany({
        databaseId: books,
        rowIds: many,
        propertyId: written.id,
        value: [herbert],
      });
      expect(
        databases.table(authors).rows.find((row) => row.id === herbert)?.values[
          back.id
        ],
      ).toHaveLength(2_000);
      expect(typicalMs(() => databases.table(books), 3)).toBeLessThan(250);
      expect(typicalMs(() => databases.table(authors), 3)).toBeLessThan(150);
      let at = 0;
      const relink = () => {
        at += 1;
        databases.rows.setMany({
          databaseId: books,
          rowIds: many.slice(0, 500),
          propertyId: written.id,
          value: at % 2 ? [austen] : [herbert],
        });
      };
      expect(typicalMs(relink, 3)).toBeLessThan(1_000);
    },
    AT_SCALE_TIMEOUT_MS,
  );
});

describe('rollups at scale', () => {
  it('reads 1,000 rows, each rolling up three of 1,000, in budget', () => {
    const items = table('Items');
    const projects = table('Projects');
    const hours = databases.rows.addProperty(items, {
      name: 'Cost',
      type: 'number',
      options: { numberFormat: 'currency', currency: 'EUR' },
    });
    const linked = databases.rows.addProperty(projects, {
      name: 'Items',
      type: 'relation',
      relation: { to: 'database', databaseId: items },
    });
    const blank = (title: string) => ({ title, values: {}, blocks: [] });
    const count = 1_000;
    const titles = Array.from({ length: count }, (_, at) => `Row ${at}`);
    const added = databases.addRows(items, titles.map(blank), undefined);
    databases.rows.setValues(
      added.map((rowId, at) => ({ rowId, values: { [hours.id]: at } })),
    );
    const owners = databases.addRows(projects, titles.map(blank), undefined);
    databases.rows.setValues(
      owners.map((rowId, at) => ({
        rowId,
        values: {
          [linked.id]: [0, 1, 2].map(
            (step) => added[(at + step) % count] ?? '',
          ),
        },
      })),
    );
    const total = databases.rows.addProperty(projects, {
      name: 'Total',
      type: 'rollup',
      rollup: { relationId: linked.id, propertyId: hours.id, function: 'sum' },
    });
    const ms = typicalMs(() => databases.table(projects), 3);
    const last = databases.table(projects).rows.at(-1);
    expect(last?.values[total.id]).toBe(count - 1 + 0 + 1);
    // About 35 ms here and 170 ms on a busy CI runner: this guards against
    // a read that grows with rows times links; check:slow holds the budget.
    expect(ms).toBeLessThan(400);
    // One related row changed reads again only the rows linking it.
    const changes: Omit<DatabaseChange, 'origin'>[] = [];
    databases.onChange(({ databaseId, rows }) =>
      changes.push({ databaseId, rows }),
    );
    databases.rows.setValue(added[5] ?? '', hours.id, 1);
    expect(changes).toContainEqual({
      databaseId: projects,
      rows: expect.arrayContaining([owners[3], owners[4], owners[5]]),
    });
    let cost = 0;
    const setOne = typicalMs(() =>
      databases.rows.setValue(added[7] ?? '', hours.id, (cost += 1)),
    );
    let name = 0;
    const rename = typicalMs(() =>
      pages.rename(added[7] ?? '', `Renamed ${(name += 1)}`),
    );
    expect(setOne).toBeLessThan(150);
    expect(rename).toBeLessThan(150);
  });
});

describe('formulas at scale', () => {
  it('work out 1,000 rows quickly', () => {
    const items = table('Items');
    const price = databases.rows.addProperty(items, {
      name: 'Price',
      type: 'number',
      options: { numberFormat: 'currency', currency: 'EUR' },
    });
    const quantity = databases.rows.addProperty(items, {
      name: 'Quantity',
      type: 'number',
    });
    const formula = (name: string, expression: string) =>
      databases.rows.addProperty(items, {
        name,
        type: 'formula',
        formula: expression,
      });
    const many = Array.from(
      { length: 1_000 },
      (_, at) => pages.create(items, `Row ${at}`).id,
    );
    databases.rows.setValues(
      many.map((rowId, at) => ({
        rowId,
        values: { [price.id]: at, [quantity.id]: at % 7 },
      })),
    );
    formula('Total', 'prop("Price") * prop("Quantity")');
    formula('Big', 'if(prop("Total") > 1000, "big", "small")');
    expect(typicalMs(() => databases.table(items))).toBeLessThan(300);
  });
});

it('works out the rows of a big table in time, whatever its size (#1185)', () => {
  const game = new ProjectStore(database.db, pages, tasks).create(
    'Game',
    '🎮',
  ).id;
  const points = databases.rows.addProperty(game, {
    name: 'Points',
    type: 'number',
  });
  databases.rows.addProperty(game, {
    name: 'Double',
    type: 'formula',
    formula: 'prop("Points") * 2',
  });
  databases.rows.addProperty(game, { name: 'Number', type: 'id' });
  databases.rows.addProperty(game, { name: 'Made by', type: 'createdBy' });
  const ids = Array.from({ length: MAX_WORKED_OUT_TASKS }, (_, at) => {
    const task = tasks.create(`Task ${at}`, 'todo', undefined, {
      projectId: game,
    });
    if (at % 2 === 0) databases.rows.setValue(task.id, points.id, at);
    return task.id;
  });
  expect(tasks.fields.workedOut(ids)).toHaveLength(ids.length);
  // One call for the rows the table shows, never one per row.
  expect(typicalMs(() => tasks.fields.workedOut(ids), 3)).toBeLessThan(500);
}, 60_000);

it('imports 10,000 rows in file order and reports overflow in the preview', () => {
  const text = `Book,Pages\nFirst,42\n${'Middle,\n'.repeat(9_998)}Last,77\nExtra,1\n`;
  expect(databases.previewCsv(text)).toMatchObject({
    rows: 10_000,
    leftOut: 1,
  });
  const made = databases.importCsv(
    { text, title: 'Books', parentId: null, projectId: null },
    undefined,
  );
  expect(made.rows).toBe(10_000);
  const { rows, properties } = databases.table(made.database.id);
  expect(rows).toHaveLength(10_000);
  expect(rows[0]?.title).toBe('First');
  expect(rows.at(-1)).toMatchObject({
    title: 'Last',
    values: { [properties[0]!.id]: 77 },
  });
});
