import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import { pageFeature } from './page-rpc.ts';
import { openWorkspace, type Workspace } from './workspace.ts';

let database: OpenedDatabase;
let workspace: Workspace;
let feature: ReturnType<typeof pageFeature>;
beforeEach(() => {
  database = openDatabase(':memory:');
  workspace = openWorkspace(database.db, {});
  feature = pageFeature(
    { workspace, db: database.db, clients: { broadcast: () => undefined } },
    { timers: false },
  );
});
afterEach(async () => {
  await feature.close?.();
  database.close();
});

const kept = () => {
  const handler = feature.handlers?.['pages.kept'];
  if (!handler) throw new Error('pages.kept is not handled');
  return handler(undefined, {} as never) as string[];
};

it('lists the Memory and Instructions pages the app keeps, and no other page', () => {
  expect(kept()).toEqual([]);
  workspace.pages.create(null, 'Ordinary');
  const personal = workspace.memory.add('Likes tea').id;
  const game = workspace.projects.create('Game', '', []);
  const instructions = workspace.instructions.open(game.id).id;
  const projectMemory = workspace.projectMemory.add(
    game.id,
    'Uses Godot',
  ).pageId;
  expect(kept().sort()).toEqual([personal, instructions, projectMemory].sort());
});
