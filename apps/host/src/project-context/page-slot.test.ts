import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { topLevelIds } from '../page-lookup.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { openWorkspace, type Workspace } from '../workspace.ts';

let database: OpenedDatabase;
let workspace: Workspace;

beforeEach(() => {
  database = openDatabase(':memory:');
  workspace = openWorkspace(database.db, {});
});
afterEach(() => database.close());

describe('a project’s page slot', () => {
  it('finds and places a page without reading the whole page tree', () => {
    const { pages, projects, instructions, projectMemory } = workspace;
    const game = projects.create('Game', '', []);
    pages.create(null, 'Design', undefined, game.id);
    const list = vi.spyOn(pages, 'list');
    const first = instructions.open(game.id);
    const memory = projectMemory.open(game.id);
    expect(instructions.page(game.id)?.id).toBe(first.id);
    expect(projectMemory.page(game.id)?.id).toBe(memory.id);
    expect(topLevelIds(database.db, game.id)).toEqual([
      first.id,
      memory.id,
      expect.any(String),
    ]);
    expect(list).not.toHaveBeenCalled();
  });

  it('keeps the two pages apart and finds each one’s project', () => {
    const { projects, instructions, projectMemory } = workspace;
    const game = projects.create('Game', '', []);
    const rules = instructions.open(game.id);
    expect(projectMemory.page(game.id)).toBeUndefined();
    const memory = projectMemory.open(game.id);
    expect(instructions.projectOfPage(rules.id)).toBe(game.id);
    expect(instructions.projectOfPage(memory.id)).toBeUndefined();
    expect(projectMemory.projectOfPage(memory.id)).toBe(game.id);
    expect(instructions.projectsWithPages()).toEqual([
      { projectId: game.id, pageId: rules.id },
    ]);
  });

  it('makes a new page when the old one is in the trash', () => {
    const { pages, projects, instructions } = workspace;
    const game = projects.create('Game', '', []);
    const old = instructions.open(game.id);
    pages.delete(old.id);
    expect(instructions.page(game.id)).toBeUndefined();
    expect(instructions.open(game.id).id).not.toBe(old.id);
  });
});
