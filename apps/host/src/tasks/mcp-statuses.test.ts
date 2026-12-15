import type { Task } from '@ariadne/contracts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startHost, type RunningHost } from '../server.ts';
import { connectClient, result } from '../test-client.ts';
import { createHostToken } from '../token.ts';

let host: RunningHost;
let client: Client;
let app: Awaited<ReturnType<typeof connectClient>>;

beforeEach(async () => {
  const token = createHostToken();
  host = await startHost({
    token,
    databasePath: ':memory:',
    port: 0,
    mcp: { token, port: 0 },
  });
  app = await connectClient(host.url, token);
  client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(host.mcpUrl!), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
});
afterEach(async () => {
  app.socket.close();
  await client.close();
  await host.close();
});

async function call(
  name: string,
  args: Record<string, unknown> = {},
  error = false,
) {
  const answer = await client.callTool({ name, arguments: args });
  const line = (answer.content as { text: string }[])[0]!.text;
  expect(!!answer.isError, line).toBe(error);
  return line;
}

describe('project statuses through the agent server', () => {
  it('lists, adds and renames statuses, and sets a task’s status by name', async () => {
    const project = result<{ id: string }>(
      await app.call('projects.create', { name: 'Game' }),
    );
    expect(await call('list_statuses', { project: 'Game' })).toContain(
      'To do (Unstarted, gray, 0 tasks, built in)',
    );

    expect(
      await call('create_status', {
        project: 'Game',
        name: 'In review',
        kind: 'started',
      }),
    ).toContain('Added In review (Started, yellow, 0 tasks, id: ');
    const created = await call('create_task', {
      title: 'Menu',
      project: 'Game',
      status: 'in review',
    });
    expect(created).toContain('in In review');
    const key = /T-\d+/.exec(created)![0];

    expect(await call('list_tasks', { status: 'In review' })).toContain(key);
    expect(await call('list_tasks', { status: 'Doing' })).toContain(
      'No Doing tasks',
    );
    expect(await call('read_task', { task: key })).toContain(
      'Status: In review',
    );

    expect(await call('update_task', { task: key, status: 'done' })).toContain(
      'moved to Done',
    );
    expect(await call('update_task', { task: key, status: 'Doing' })).toContain(
      'moved to Doing',
    );
    expect(
      await call('update_task', { task: key, status: 'Shipped' }, true),
    ).toContain('no status called “Shipped”');
    expect(await call('list_tasks', { project: 'Game' })).toContain(
      `${key} [doing: Doing]`,
    );

    const statuses = result<{ id: string; name: string }[]>(
      await app.call('taskStatuses.list', { projectId: project.id }),
    );
    const review = statuses.find((s) => s.name === 'In review')!;
    expect(
      await call('update_status', { id: review.id, name: 'Review', index: 0 }),
    ).toContain('Updated Review');
    expect(
      result<Task[]>(await app.call('tasks.list')).find((t) => t.key === key)
        ?.statusId !== review.id,
    ).toBe(true);
    expect(await call('update_status', { id: review.id }, true)).toContain(
      'Give a new name',
    );
  });

  it('deletes a status only for agents, moving its tasks', async () => {
    const project = result<{ id: string }>(
      await app.call('projects.create', { name: 'Game' }),
    );
    const review = result<{ id: string }>(
      await app.call('taskStatuses.create', {
        projectId: project.id,
        name: 'In review',
        kind: 'started',
      }),
    );
    const doing = result<{ id: string; name: string }[]>(
      await app.call('taskStatuses.list', { projectId: project.id }),
    ).find((s) => s.name === 'Doing')!;
    // The agent server's tools are the agents'; the assistant never sees these.
    const tools = (await client.listTools()).tools.map((tool) => tool.name);
    expect(tools).toContain('delete_status');
    expect(
      await call('delete_status', { id: review.id, move_to: doing.id }),
    ).toContain('Removed In review; 0 tasks moved to Doing');
  });
});
