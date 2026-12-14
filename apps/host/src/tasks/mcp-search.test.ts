import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { PageStore } from '../pages.ts';
import { TaskStore } from './store.ts';

let database: OpenedDatabase;
let tasks: TaskStore;
let client: Client;

beforeEach(async () => {
  database = openDatabase(':memory:');
  const pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  const server = workspaceServer({ pages, tasks });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
});
afterEach(async () => {
  await client.close();
  database.close();
});

async function search(args: Record<string, unknown>): Promise<string> {
  const result = (await client.callTool({
    name: 'search_tasks',
    arguments: args,
  })) as { content: { text: string }[] };
  return result.content[0]?.text ?? '';
}

describe('search_tasks', () => {
  it('finds an archived task and restores it through update_task', async () => {
    const done = tasks.create('Orchid', 'done');
    tasks.archive.run(new Date('2099-01-01T00:00:00Z'));
    expect(await search({ query: 'Orchid' })).toContain('[done, archived]');
    await client.callTool({
      name: 'update_task',
      arguments: { task: done.key, unarchive: true },
    });
    expect(tasks.list()).toEqual([done]);
  });

  it('comments on an archived task and names it in the comment', async () => {
    const done = tasks.create('Orchid', 'done');
    tasks.archive.run(new Date('2099-01-01T00:00:00Z'));
    const result = (await client.callTool({
      name: 'add_task_comment',
      arguments: { task: done.key, body: 'Still **relevant**' },
    })) as { isError?: boolean; content: { text: string }[] };
    expect(result.isError).toBeFalsy();
    expect(result.content[0]?.text).toContain('Commented on');
    expect(tasks.find(done.key).archived).toBe(true);
  });

  it('finds what the search palette finds, without loading every task', async () => {
    const epic = tasks.add('Boat epic', { kind: 'epic' });
    const hull = tasks.add('Paint the hull', { parentId: epic.id });
    const mast = tasks.add('Raise the mast', { parentId: epic.id });
    tasks.add('Buy hull paint');
    tasks.setFields(mast.id, { blockedBy: [hull.id] });
    tasks.move(hull.id, { status: 'done' });
    const list = vi.spyOn(tasks, 'list');

    for (const query of ['hull', 'pa', 'T-2', 'boat', 'nothing']) {
      const palette = tasks.search(query, { limit: 10 }).map((hit) => hit.key);
      const agent = [...(await search({ query })).matchAll(/^- (T-\d+)/gm)];
      expect(agent.map((match) => match[1])).toEqual(palette);
    }
    expect(await search({ query: 'boat' })).toBe(
      `- T-1 [todo, epic] Boat epic {tasks: 1 of 2 done} (id: ${epic.id})`,
    );
    expect(await search({ query: 'hull' })).toContain(
      `- T-2 [done] Paint the hull {parent: T-1, blocks: T-3} (id: ${hull.id})`,
    );
    expect(await search({ query: 'mast' })).toBe(
      `- T-3 [todo] Raise the mast {parent: T-1, blocked by: T-2 (done)} (id: ${mast.id})`,
    );
    expect(list).not.toHaveBeenCalled();
  });
});
