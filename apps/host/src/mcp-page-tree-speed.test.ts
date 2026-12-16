import { describe, expect, it } from 'vitest';
import { typicalMsAsync } from '../../../test-fixtures/timing.ts';
import { listPages, seed, usePageTree } from './test-fixtures/page-tree.ts';

usePageTree();

describe('list_pages speed', () => {
  it('stays quick in a workspace of 10,000 pages', async () => {
    seed((create) => {
      const roots = Array.from(
        { length: 1_000 },
        (_, i) => create(null, `Area ${i}`).id,
      );
      for (let i = 0; i < 9_000; i += 1)
        create(roots[i % roots.length]!, `Note ${i}`);
    });
    // It walked every page once per parent: about a second at this size.
    expect(await typicalMsAsync(() => listPages())).toBeLessThan(250);
  }, 20_000);
});
