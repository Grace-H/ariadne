import { afterEach, describe, expect, it } from 'vitest';
import { startHost, type RunningHost } from '../server.ts';
import { connectClient, result } from '../test-client.ts';
import { createHostToken } from '../token.ts';

const TOKEN = createHostToken();
let host: RunningHost | undefined;

afterEach(async () => {
  await host?.close();
  host = undefined;
});

interface Status {
  id: string;
  name: string;
  kind: string;
}

describe('project statuses over RPC', () => {
  it('sets, uses, removes and restores a project’s statuses, and tells other clients', async () => {
    host = await startHost({ token: TOKEN, databasePath: ':memory:', port: 0 });
    const app = await connectClient(host.url, TOKEN);
    const other = await connectClient(host.url, TOKEN);
    const project = result<{ id: string }>(
      await app.call('projects.create', { name: 'Game' }),
    );
    expect(result<Status[]>(await app.call('taskStatuses.list', null))).toEqual(
      [],
    );

    const review = result<Status>(
      await app.call('taskStatuses.create', {
        projectId: project.id,
        name: ' In  review ',
        kind: 'started',
      }),
    );
    expect(review).toMatchObject({ name: 'In review', color: 'yellow' });
    const seen = other.events.length;
    const task = result<{ id: string }>(
      await app.call('tasks.create', {
        title: 'Menu',
        projectId: project.id,
        statusId: review.id,
      }),
    );
    expect(
      result<{ status: string; statusId: string }[]>(
        await app.call('tasks.list'),
      ).find((t) => t.statusId === review.id),
    ).toMatchObject({ status: 'doing' });
    expect(other.events.length).toBeGreaterThan(seen);

    const statuses = result<Status[]>(
      await app.call('taskStatuses.list', { projectId: project.id }),
    );
    const doing = statuses.find((s) => s.name === 'Doing');
    expect(statuses.map((s) => s.name)).toEqual([
      'To do',
      'Doing',
      'In review',
      'Done',
    ]);
    const removed = result<{
      status: Status;
      index: number;
      taskIds: string[];
    }>(
      await app.call('taskStatuses.remove', {
        id: review.id,
        moveTo: doing?.id,
      }),
    );
    expect(removed.taskIds).toEqual([task.id]);
    expect(
      await app.call('taskStatuses.remove', {
        id: doing?.id,
        moveTo: doing?.id,
      }),
    ).toMatchObject({ error: { code: 'bad_request' } });
    await app.call('taskStatuses.restore', removed);
    expect(
      result<Status[]>(
        await app.call('taskStatuses.list', { projectId: project.id }),
      ).map((s) => s.name),
    ).toContain('In review');
    expect(
      await app.call('taskStatuses.create', {
        projectId: project.id,
        name: '',
        kind: 'started',
      }),
    ).toMatchObject({ error: { code: 'invalid_params' } });
    app.socket.close();
    other.socket.close();
  });
});
