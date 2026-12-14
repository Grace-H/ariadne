import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { openWorkspace, type Workspace } from '../workspace.ts';

let database: OpenedDatabase;
let workspace: Workspace;
let client: Client;

beforeEach(async () => {
  database = openDatabase(':memory:');
  workspace = openWorkspace(database.db, {});
  const { pages, tasks, projects, userOnly } = workspace;
  // Wired like server.ts: before any Memory page exists.
  const server = workspaceServer({ pages, tasks, projects, userOnly });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientSide);
});
afterEach(async () => {
  await client.close();
  database.close();
});

async function call(name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { text: result.content[0]?.text ?? '', isError: !!result.isError };
}

/** The user's page, a project's page and each one's Memory page. */
function memoryPages() {
  const personal = workspace.memory.add('Likes tea').id;
  const game = workspace.projects.create('Game', '', []);
  const other = workspace.projects.create('Other', '', []);
  const project = workspace.projectMemory.add(game.id, 'Uses Godot').pageId;
  const elsewhere = workspace.projectMemory.add(other.id, 'Uses Unity').pageId;
  return { personal, project, elsewhere };
}

describe('Memory pages through page tools', () => {
  it('refuses every page tool on the personal and every project Memory page, also ones made after the server started', async () => {
    const { personal, project, elsewhere } = memoryPages();
    for (const id of [personal, project, elsewhere]) {
      const attempts: [string, Record<string, unknown>][] = [
        ['append_to_page', { id, markdown: 'x' }],
        ['rename_page', { id, title: 'Hacked' }],
        ['delete_page', { id }],
        ['move_page', { id, project: null }],
        ['duplicate_page', { id }],
        ['set_page_icon', { id, icon: '🔥' }],
        ['create_page', { title: 'Sub', parent_id: id }],
      ];
      for (const [name, args] of attempts) {
        const answer = await call(name, args);
        expect(answer.isError, `${name} on ${id}`).toBe(true);
        expect(answer.text).toMatch(/Only the user changes a Memory page/);
      }
    }
    expect(workspace.pages.list().find((p) => p.id === personal)?.title).toBe(
      'Memory',
    );
  });

  it('refuses trashing or moving a parent that holds a Memory page', async () => {
    const { project } = memoryPages();
    const parent = workspace.pages.create(null, 'Folder');
    workspace.pages.move(project, parent.id, 0);
    for (const answer of [
      await call('delete_page', { id: parent.id }),
      await call('move_page', { id: parent.id, project: null }),
    ]) {
      expect(answer.isError).toBe(true);
      expect(answer.text).toMatch(/Only the user changes a Memory page/);
    }
    expect(
      workspace.pages.list().find((p) => p.id === parent.id),
    ).toBeDefined();
  });

  it('still lets agents change ordinary pages and save facts to Memory', async () => {
    const page = workspace.pages.create(null, 'Notes');
    expect(
      (await call('rename_page', { id: page.id, title: 'Ideas' })).isError,
    ).toBe(false);
    const game = workspace.projects.create('Game', '', []);
    workspace.memory.add('Likes tea');
    workspace.projectMemory.add(game.id, 'Uses Godot');
    expect(workspace.projectMemory.read(game.id).lines).toBeGreaterThan(0);
  });
});
