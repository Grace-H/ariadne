import { execFileSync } from 'node:child_process';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  assistant,
  create,
  dir,
  fakeClaude,
  folder,
  projectId,
  settled,
  until,
  useRunsFixture,
} from './runs-test-setup.ts';

useRunsFixture();

async function finishedRun() {
  const agent = fakeClaude(() => []);
  const runs = create(agent);
  const { id } = await runs.start({
    projectId,
    prompt: 'Hi',
    permissionMode: 'plan',
  });
  await settled(runs, id);
  return { runs, id, agent };
}

it('refuses a continuation without recording it and resumes in the folder picked again', async () => {
  const { runs, id, agent } = await finishedRun();
  const moved = join(dir, 'moved');
  const before = runs.read(id);
  renameSync(folder, moved);
  await expect(runs.reply(id, 'Again')).rejects.toThrow(
    'This run’s folder is gone',
  );
  expect(runs.read(id)).toEqual(before);
  expect(agent.calls).toHaveLength(1);
  expect(await runs.folders.missing(id)).toBe(true);
  await expect(
    runs.folders.find(id, folder, join(dir, 'absent')),
  ).rejects.toThrow();
  expect(runs.get(id).folder).toBe(folder);
  expect((await runs.folders.find(id, folder, moved)).folder).toBe(moved);
  expect(await runs.folders.missing(id)).toBe(false);
  await runs.reply(id, 'Again');
  await settled(runs, id);
  expect(agent.calls[1]?.cwd).toBe(moved);
});

it('only removes a run whose folder is still missing, and announces the removal', async () => {
  const { runs, id } = await finishedRun();
  await expect(runs.folders.removeMissing(id, folder)).rejects.toThrow();
  renameSync(folder, join(dir, 'away'));
  const changes: unknown[] = [];
  runs.onChange((change) => changes.push(change));
  await runs.folders.removeMissing(id, folder);
  expect(runs.list()).toEqual([]);
  expect(() => runs.read(id)).toThrow('does not exist');
  expect(changes).toContainEqual({ kind: 'removed', runId: id });
});

it('lets a reply reach a working run whose folder vanished, since its agent has the folder open', async () => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let started = () => {};
  const working = new Promise<void>((resolve) => (started = resolve));
  const seen: string[] = [];
  const runs = create(
    fakeClaude(async function* (text) {
      seen.push(text);
      if (seen.length === 1) {
        started();
        await gate;
      }
      yield assistant({ type: 'text', text: 'ok' });
    }),
  );
  try {
    const { id } = await runs.start({
      projectId,
      prompt: 'Hi',
      permissionMode: 'plan',
    });
    await working;
    renameSync(folder, join(dir, 'away'));
    await runs.reply(id, 'More');
    release();
    await settled(runs, id);
    expect(seen).toContain('More');
  } finally {
    release();
  }
});

it('removes a run with its pair untouched but unpaired, and refuses one with a working copy', async () => {
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
      { cwd: folder, stdio: 'ignore' },
    );
  git('init', '-q', '-b', 'main');
  writeFileSync(join(folder, 'README.md'), 'Game\n');
  git('add', '.');
  git('commit', '-q', '-m', 'Start');
  const claude = fakeClaude(async function* (_text, options) {
    writeFileSync(join(options.cwd!, `${options.model}.txt`), 'x\n');
    yield assistant({ type: 'text', text: 'ok' });
  });
  const runs = create(claude, { worktrees: join(dir, 'worktrees') });
  const first = await runs.start({
    projectId,
    prompt: 'Alpha task',
    harness: 'claude',
    model: 'opus',
    permissionMode: 'acceptEdits',
    queue: true,
    alsoRun: { harness: 'claude', model: 'sonnet' },
  });
  const second = first.pairedWith!;
  await until(runs, () =>
    [first.id, second].every((id) => runs.get(id).review === 'pending'),
  );
  renameSync(folder, join(dir, 'away'));
  // Its working copy and branch would stay behind, so it stays.
  await expect(runs.folders.removeMissing(first.id, folder)).rejects.toThrow(
    'working copy',
  );
  renameSync(join(dir, 'away'), folder);
  await runs.discard(first.id);
  renameSync(folder, join(dir, 'away'));
  const changes: unknown[] = [];
  runs.onChange((change) => changes.push(change));
  await runs.folders.removeMissing(first.id, folder);
  expect(runs.get(second).pairedWith).toBeNull();
  expect(changes).toContainEqual({ kind: 'removed', runId: first.id });
});
