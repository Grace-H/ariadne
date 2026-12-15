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

describe('milestones over RPC', () => {
  it('plans, completes, deletes and restores a milestone, and tells other clients', async () => {
    host = await startHost({ token: TOKEN, databasePath: ':memory:', port: 0 });
    const app = await connectClient(host.url, TOKEN);
    const other = await connectClient(host.url, TOKEN);
    const project = result<{ id: string }>(
      await app.call('projects.create', { name: 'Game' }),
    );
    const milestone = result<{ id: string }>(
      await app.call('milestones.create', {
        projectId: project.id,
        name: '  Alpha  build ',
        targetDate: '2026-12-31',
      }),
    );
    const task = result<{ id: string }>(
      await app.call('tasks.create', {
        title: 'Menu',
        projectId: project.id,
      }),
    );
    expect(
      await app.call('tasks.setFields', {
        id: task.id,
        milestoneId: milestone.id,
      }),
    ).toMatchObject({ result: { milestoneId: milestone.id } });
    expect(
      await app.call('milestones.create', {
        projectId: project.id,
        name: 'Bad day',
        targetDate: '31-12-2026',
      }),
    ).toMatchObject({ error: { code: 'invalid_params' } });
    expect(
      await app.call('milestones.update', {
        id: milestone.id,
        completed: true,
      }),
    ).toMatchObject({
      result: { name: 'Alpha build', completedAt: expect.any(String) },
    });

    const removed = result<{
      milestone: { id: string };
      taskIds: string[];
    }>(await app.call('milestones.delete', { id: milestone.id }));
    expect(removed.taskIds).toEqual([task.id]);
    expect(result(await other.call('milestones.list'))).toEqual([]);
    expect(
      await app.call('milestones.restore', {
        milestone: removed.milestone,
        taskIds: removed.taskIds,
      }),
    ).toMatchObject({ result: { restored: 1 } });
    expect(
      result(await other.call('milestones.list', { projectId: project.id })),
    ).toMatchObject([{ id: milestone.id, name: 'Alpha build' }]);
    expect(
      other.events.filter((event) => event.event === 'tasks.changed').length,
    ).toBeGreaterThanOrEqual(5);
    app.socket.close();
    other.socket.close();
  });
});
