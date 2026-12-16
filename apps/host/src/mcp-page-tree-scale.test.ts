import { describe, expect, it } from 'vitest';
import { MAX_TREE_LINES } from './mcp-page-tree.ts';
import { listPages, seed, usePageTree } from './test-fixtures/page-tree.ts';

usePageTree();

// Quick since the tree is seeded straight into SQLite, so these stay in pnpm check;
// the timing test is mcp-page-tree-speed.test.ts, in the slow set.
describe('list_pages at scale', () => {
  it('lists at most a few hundred pages and says how many are left', async () => {
    seed((create) => {
      for (let i = 0; i < MAX_TREE_LINES + 20; i += 1)
        create(null, `Page ${i}`);
    });
    const { text } = await listPages();
    const lines = text.split('\n');
    expect(lines).toHaveLength(MAX_TREE_LINES + 1);
    expect(lines.at(-1)).toBe(
      '…and 20 more pages. List the pages inside one with parent_id, keep to a project with project, or find one with search_pages.',
    );
  });

  it('counts each page left out once, with the pages inside it', async () => {
    // The cap falls inside the third area.
    seed((create) => {
      for (let area = 0; area < 3; area += 1) {
        const top = create(null, `Area ${area}`);
        for (let note = 0; note < 200; note += 1) {
          const page = create(top.id, `Note ${note}`);
          if (note === 199) create(page.id, 'Deep');
        }
      }
    });
    // 606 pages, 202 lines per area (the area, 200 notes, one deep page).
    // 500 shown: 404 in the first two areas, then Area 2 and 95 notes.
    // Left: 105 notes and the deep page, 106.
    const lines = (await listPages()).text.split('\n');
    expect(lines).toHaveLength(MAX_TREE_LINES + 1);
    expect(lines.at(-1)).toMatch(/^…and 106 more pages\./);
    // With depth 1, only the three areas, each holding 201 pages.
    expect((await listPages({ depth: 1 })).text).toMatch(
      /^- Area 0 \(id: [^,]+, 201 more inside\)\n- Area 1 .+\n- Area 2 .+201 more inside\)$/,
    );
  });

  it('lists a chain thousands of pages deep', async () => {
    seed((create) => {
      let parent: string | null = null;
      for (let i = 0; i < 5_000; i += 1)
        parent = create(parent, `Level ${i}`).id;
    });
    const { text, isError } = await listPages({ depth: 1 });
    expect(isError).toBe(false);
    expect(text).toMatch(/^- Level 0 \(id: [^,]+, 4999 more inside\)$/);
    expect((await listPages()).text.split('\n')).toHaveLength(50);
  });
});
