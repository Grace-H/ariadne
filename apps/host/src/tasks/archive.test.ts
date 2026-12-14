import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { TaskStore } from './store.ts';

let db: OpenedDatabase;
let tasks: TaskStore;
beforeEach(() => {
  db = openDatabase(':memory:');
  tasks = new TaskStore(db.db);
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2024-01-31T12:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  db.close();
});

it.each([
  ['week', '2024-02-07'],
  ['month', '2024-02-29'],
  ['quarter', '2024-04-30'],
] as const)('archives at the exact %s boundary', (after, day) => {
  expect(tasks.archive.after()).toBe('month');
  tasks.archive.setAfter(after, new Date());
  const done = tasks.create('Orchid', 'done');
  const open = tasks.create('Open');
  const at = new Date(day + 'T12:00:00Z');
  tasks.archive.run(new Date(at.getTime() - 1));
  expect(tasks.list()).toHaveLength(2);
  const changed = vi.fn();
  tasks.onChange(changed);
  tasks.archive.run(at);
  tasks.archive.run(at);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(tasks.list()).toEqual([open]);
  expect(tasks.search('Orchid', { limit: 5 })).toMatchObject([{ id: done.id }]);
  expect(tasks.find(done.key).archived).toBe(true);
  expect(tasks.all()).toContainEqual({ ...done, archived: true });
  expect(tasks.archive.restore(done.id)).toBe(true);
  tasks.archive.run(at);
  expect(tasks.get(done.id)).toEqual(done);
  expect(tasks.list()).toHaveLength(2);
});

it('catches up on a shorter setting, checks hourly and stops on close', () => {
  tasks.archive.setAfter('never', new Date());
  tasks.create('Old', 'done');
  vi.setSystemTime(new Date('2024-03-01T11:00:00Z'));
  const stop = tasks.archive.start(() => new Date());
  expect(tasks.list()).toHaveLength(1);
  tasks.archive.setAfter('week', new Date());
  expect(tasks.list()).toHaveLength(0);
  const fresh = tasks.create('Fresh', 'done');
  vi.setSystemTime(new Date('2024-03-08T10:00:00Z'));
  vi.advanceTimersByTime(3600000);
  expect(tasks.list()).toHaveLength(0);
  tasks.archive.restore(fresh.id);
  tasks.move(fresh.id, { status: 'todo' });
  tasks.move(fresh.id, { status: 'done' });
  stop();
  vi.advanceTimersByTime(7 * 86400000);
  expect(tasks.list()).toHaveLength(1);
  tasks.archive.run(new Date());
  expect(tasks.list()).toHaveLength(0);
});
