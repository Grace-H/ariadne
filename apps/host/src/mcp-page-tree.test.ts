import { describe, expect, it } from 'vitest';
import {
  listPages,
  pages,
  projects,
  usePageTree,
} from './test-fixtures/page-tree.ts';

usePageTree();

describe('list_pages', () => {
  it('lists the tree in order, inside a page or to a depth', async () => {
    const plans = pages.create(null, 'Plans');
    const trip = pages.create(plans.id, 'Trip');
    pages.create(trip.id, 'Packing');
    pages.create(null, 'Ideas');

    const tree = (await listPages()).text.split('\n');
    expect(tree[0]).toBe(`- Plans (id: ${plans.id})`);
    expect(tree[1]).toBe(`  - Trip (id: ${trip.id})`);
    expect(tree[2]).toMatch(/^ {4}- Packing \(id: /);
    expect(tree[3]).toMatch(/^- Ideas \(id: /);

    expect((await listPages({ parent_id: plans.id })).text).toMatch(
      /^Pages inside “Plans”:\n- Trip \(id: .+\)\n {2}- Packing/,
    );
    expect((await listPages({ depth: 1 })).text).toContain(
      `- Plans (id: ${plans.id}, 2 more inside)`,
    );
    expect((await listPages({ parent_id: trip.id, depth: 1 })).text).toMatch(
      /^Pages inside “Trip”:\n- Packing \(id: [^,]+\)$/,
    );
  });

  it('says when a page has nothing inside or does not exist', async () => {
    const empty = pages.create(null, 'Empty');
    expect((await listPages({ parent_id: empty.id })).text).toBe(
      '“Empty” has no pages inside it.',
    );
    expect(await listPages({ parent_id: crypto.randomUUID() })).toEqual({
      text: 'No page has that id (it may be in the trash). list_pages shows them.',
      isError: true,
    });
    const orbit = projects.create('Orbit', '', []);
    expect(await listPages({ project: orbit.id, parent_id: empty.id })).toEqual(
      {
        text: 'That page is not in Orbit. Leave out the project, or pick a page inside it.',
        isError: true,
      },
    );
  });
});
