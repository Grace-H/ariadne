import { expect, it } from 'vitest';
import { loadTable } from './table-rows-fixture.ts';

it('keeps values with their pages when the table order changes', async () => {
  const { rows, database, pages, minutes } = await loadTable(3);
  expect(rows.loaded).toBe(true);
  expect(rows.rows().map((row) => row.values[minutes])).toEqual([0, 1, 2]);
  rows.show(
    database,
    pages.map((page) => ({ ...page, position: -page.position })),
  );
  expect(rows.rows().map((row) => row.values[minutes])).toEqual([2, 1, 0]);
});
