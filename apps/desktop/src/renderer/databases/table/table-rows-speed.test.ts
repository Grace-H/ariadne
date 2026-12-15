import { describe, expect, it } from 'vitest';
import { typicalMs } from '../../../../../../test-fixtures/timing.ts';
import { loadTable } from './table-rows-fixture.ts';

describe('TableRows', () => {
  it('lays out a 10,000-row table quickly', async () => {
    const count = 10_000;
    const { rows, database, pages, minutes } = await loadTable(count);
    expect(rows.loaded).toBe(true);
    expect(rows.rows()).toHaveLength(count);
    expect(rows.rows()[9_999]?.values[minutes]).toBe(9_999);
    // Every page-list change lays the rows out again.
    expect(typicalMs(() => rows.show(database, pages))).toBeLessThan(100);
    expect(typicalMs(() => rows.rows())).toBeLessThan(100);
  });
});
