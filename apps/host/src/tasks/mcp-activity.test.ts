import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiConnections } from '../db/connections-schema.ts';
import { agentRuns } from '../db/schema.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { ActorOrigin } from '../origins.ts';
import { PageStore } from '../pages.ts';
import { TaskStore } from './store.ts';

let database: OpenedDatabase;
let tasks: TaskStore;
let client: Client;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-10T14:00:00Z'));
  database = openDatabase(':memory:');
  const pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  // The assistant's own tools, as the chat gets them.
  const server = workspaceServer({
    pages,
    tasks,
    actor: { kind: 'assistant' },
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
});
afterEach(async () => {
  await client.close();
  database.close();
  vi.useRealTimers();
});

async function call(name: string, args: Record<string, unknown>) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
  };
  return result.content[0]?.text ?? '';
}

describe('read_task_activity', () => {
  it('reads what happened to a task, the assistant’s own changes named as one entry', async () => {
    const task = tasks.create('Fix the jump');
    await call('update_task', {
      task: 'T-1',
      status: 'doing',
      priority: 'high',
      title: 'Fix the double jump',
    });
    expect(await call('read_task_activity', { task: 'T-1' })).toBe(
      [
        'Activity of T-1 “Fix the double jump”, newest first ("You" is the user):',
        '- #2 2026-12-10T14:00:00.000Z: The assistant renamed it from “Fix the jump” to “Fix the double jump”, moved it from To do to Doing and set the priority to High.',
        '- #1 2026-12-10T14:00:00.000Z: You created the task.',
      ].join('\n'),
    );
    expect(tasks.activity.list(task.id).entries).toHaveLength(2);
  });

  it('filters before paging and distinguishes named agents from unnamed ones', async () => {
    const task = tasks.create('Busy');
    const rename = (title: string, name: string | null) =>
      tasks.rename(
        task.id,
        title,
        new ActorOrigin({ kind: 'agent', name, runId: null }),
      );
    rename('A', 'Codex');
    rename('B', 'Claude Code');
    rename('C', 'Codex');
    rename('D', null);
    await call('update_task', { task: task.key, status: 'doing' });
    const read = (actor: string, before?: number) =>
      call('read_task_activity', { task: task.key, actor, limit: 1, before });
    expect(await read('user')).toContain('#1 ');
    expect(await read('assistant')).toContain('#6 ');
    expect(await read('agent')).toContain('#5 ');
    expect(await read('agent:Codex')).toContain('pass before: 4');
    const last = await read('agent:Codex', 4);
    expect(last).toContain('#2 ');
    expect(last).not.toContain('Older entries');
    expect(await read('agent:Missing')).toContain('no matching activity');
  });

  it('uses the connection name for an edit recorded under the tool name', async () => {
    const task = tasks.create('Draft');
    const runId = '11111111-1111-4111-8111-111111111111';
    const connection = 'codex-12345678';
    const at = new Date().toISOString();
    database.db
      .insert(aiConnections)
      .values({
        id: connection,
        harness: 'codex',
        name: 'Work account',
        createdAt: at,
      })
      .run();
    database.db
      .insert(agentRuns)
      .values({
        id: runId,
        connection,
        harness: 'codex',
        title: 'Edit',
        folder: '/test',
        status: 'done',
        permissionMode: 'plan',
        createdAt: at,
        updatedAt: at,
      })
      .run();
    tasks.rename(
      task.id,
      'Ready',
      new ActorOrigin({ kind: 'agent', name: 'Codex', runId }),
    );
    const page = tasks.activity.list(task.id);
    expect(page.agentNames).toEqual(
      expect.arrayContaining(['Codex', 'Work account']),
    );
    expect(page.entries[0]?.actor).toMatchObject({
      name: 'Work account',
      runId,
    });
    expect(
      await call('read_task_activity', {
        task: task.key,
        actor: 'agent:Work account',
      }),
    ).toContain('Work account renamed');
    expect(
      await call('read_task_activity', {
        task: task.key,
        actor: 'agent:Codex',
      }),
    ).toContain('no matching activity');
  });

  it('follows a renamed connection and groups connections sharing a name', async () => {
    const task = tasks.create('Draft');
    const at = new Date().toISOString();
    const run = (n: number, connection: string) => {
      const runId = `2222222${n}-2222-4222-8222-222222222222`;
      database.db
        .insert(aiConnections)
        .values({
          id: connection,
          harness: 'codex',
          name: 'Old',
          createdAt: at,
        })
        .run();
      database.db
        .insert(agentRuns)
        .values({
          id: runId,
          connection,
          harness: 'codex',
          title: 'Edit',
          folder: '/test',
          status: 'done',
          permissionMode: 'plan',
          createdAt: at,
          updatedAt: at,
        })
        .run();
      tasks.rename(
        task.id,
        `Title ${n}`,
        new ActorOrigin({ kind: 'agent', name: 'Codex', runId }),
      );
    };
    run(1, 'codex-aaaaaaaa');
    run(2, 'codex-bbbbbbbb');
    // Both connections are renamed after their edits were recorded.
    database.db.update(aiConnections).set({ name: 'Shared' }).run();
    const text = await call('read_task_activity', {
      task: task.key,
      actor: 'agent:Shared',
    });
    expect(text).toContain('Title 1');
    expect(text).toContain('Title 2');
    expect(
      await call('read_task_activity', { task: task.key, actor: 'agent:Old' }),
    ).toContain('no matching activity');
  });

  it('says where to read further back', async () => {
    tasks.create('Busy');
    for (let i = 1; i <= 3; i += 1) tasks.rename(tasks.find('T-1').id, `B${i}`);
    const first = await call('read_task_activity', { task: 'T-1', limit: 2 });
    expect(first).toContain('pass before: 3 to read them');
    expect(
      await call('read_task_activity', { task: 'T-1', before: 3 }),
    ).toContain('#2');
    expect(await call('read_task_activity', { task: 'T-1', before: 1 })).toBe(
      'T-1 has no older activity.',
    );
  });
});
