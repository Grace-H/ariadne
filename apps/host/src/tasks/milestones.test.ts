import { MAX_PROJECT_MILESTONES } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore, type TaskChange } from './store.ts';

let database: OpenedDatabase;
let tasks: TaskStore;
let projects: ProjectStore;
let changes: TaskChange[];

beforeEach(() => {
  database = openDatabase(':memory:');
  tasks = new TaskStore(database.db);
  projects = new ProjectStore(database.db, new PageStore(database.db), tasks);
  changes = [];
  tasks.onChange((change) => changes.push(change));
});
afterEach(() => database.close());

const alpha = {
  name: 'Alpha',
  targetDate: '2026-12-31',
  description: 'Playable',
};

describe('milestones', () => {
  it('lists a project’s milestones by target day', () => {
    const game = projects.create('Game').id;
    const other = projects.create('Other').id;
    tasks.milestones.create(game, {
      ...alpha,
      name: 'Beta',
      targetDate: '2027-03-01',
    });
    tasks.milestones.create(game, alpha);
    tasks.milestones.create(other, { ...alpha, name: 'Elsewhere' });

    expect(tasks.milestones.list(game).map((m) => m.name)).toEqual([
      'Alpha',
      'Beta',
    ]);
    expect(tasks.milestones.list()).toHaveLength(3);
  });

  it('puts a task in a milestone of its own project and refuses another’s', () => {
    const game = projects.create('Game').id;
    const other = projects.create('Other').id;
    const milestone = tasks.milestones.create(game, alpha);
    const elsewhere = tasks.milestones.create(other, alpha);
    const task = tasks.add('Menu', { projectId: game });
    const loose = tasks.add('Loose');

    changes = [];
    expect(
      tasks.setFields(task.id, { milestoneId: milestone.id }, 'app')
        .milestoneId,
    ).toBe(milestone.id);
    expect(changes).toEqual([{ kind: 'list', origin: 'app' }]);
    expect(() =>
      tasks.setFields(task.id, { milestoneId: elsewhere.id }),
    ).toThrow('another project');
    expect(() =>
      tasks.setFields(loose.id, { milestoneId: milestone.id }),
    ).toThrow('another project');
    expect(tasks.get(task.id).milestoneId).toBe(milestone.id);
    expect(
      tasks.setFields(task.id, { milestoneId: null }).milestoneId,
    ).toBeNull();
  });

  it('takes a task, and the tasks inside it, out of its milestone when it changes project', () => {
    const game = projects.create('Game').id;
    const other = projects.create('Other').id;
    const milestone = tasks.milestones.create(game, alpha);
    const parent = tasks.add('Parent', { projectId: game });
    const child = tasks.add('Child', { parentId: parent.id });
    tasks.setFields(parent.id, { milestoneId: milestone.id });
    tasks.setFields(child.id, { milestoneId: milestone.id });

    tasks.setFields(parent.id, { projectId: other });

    expect(tasks.get(parent.id).milestoneId).toBeNull();
    expect(tasks.get(child.id)).toMatchObject({
      projectId: other,
      milestoneId: null,
    });
  });

  it('completes and reopens a milestone, keeping the first completion time', () => {
    const game = projects.create('Game').id;
    const { id } = tasks.milestones.create(game, alpha);

    const done = tasks.milestones.update(id, { completed: true });
    expect(done.completedAt).not.toBeNull();
    expect(tasks.milestones.update(id, { completed: true }).completedAt).toBe(
      done.completedAt,
    );
    expect(
      tasks.milestones.update(id, { completed: false }).completedAt,
    ).toBeNull();
    expect(
      tasks.milestones.update(id, {
        name: 'Alpha 2',
        targetDate: '2027-01-05',
      }),
    ).toMatchObject({
      name: 'Alpha 2',
      targetDate: '2027-01-05',
      description: 'Playable',
    });
  });

  it('deletes a milestone, leaves its tasks in the project and restores it', () => {
    const game = projects.create('Game').id;
    const milestone = tasks.milestones.create(game, alpha);
    const a = tasks.add('A', { projectId: game });
    const b = tasks.add('B', { projectId: game });
    tasks.setFields(a.id, { milestoneId: milestone.id });
    tasks.setFields(b.id, { milestoneId: milestone.id });

    const removed = tasks.milestones.delete(milestone.id);
    expect(removed.taskIds.sort()).toEqual([a.id, b.id].sort());
    expect(tasks.milestones.list()).toEqual([]);
    expect(tasks.get(a.id)).toMatchObject({
      projectId: game,
      milestoneId: null,
    });

    // One task joined another milestone meanwhile; it stays there.
    const later = tasks.milestones.create(game, { ...alpha, name: 'Later' });
    tasks.setFields(b.id, { milestoneId: later.id });
    const back = tasks.milestones.restore(removed.milestone, removed.taskIds);
    expect(back.restored).toBe(1);
    expect(tasks.get(a.id).milestoneId).toBe(milestone.id);
    expect(tasks.get(b.id).milestoneId).toBe(later.id);
    expect(() =>
      tasks.milestones.restore(removed.milestone, removed.taskIds),
    ).toThrow('already back');
  });

  it('goes with its project', () => {
    const game = projects.create('Game').id;
    const milestone = tasks.milestones.create(game, alpha);
    const task = tasks.add('A', { projectId: game });
    tasks.setFields(task.id, { milestoneId: milestone.id });

    projects.delete(game);

    expect(tasks.milestones.list()).toEqual([]);
    expect(tasks.get(task.id).milestoneId).toBeNull();
  });

  it('notes a milestone change in the task’s activity', () => {
    const game = projects.create('Game').id;
    const milestone = tasks.milestones.create(game, alpha);
    const task = tasks.add('A', { projectId: game });
    tasks.setFields(task.id, { milestoneId: milestone.id });
    tasks.milestones.delete(milestone.id);

    const fields = tasks.activity
      .list(task.id)
      .entries.flatMap((entry) => entry.changes)
      .filter((change) => change.field === 'milestone');
    expect(fields).toMatchObject([
      { from: { name: 'Alpha' }, to: null },
      { from: null, to: { name: 'Alpha' } },
    ]);
  });

  it('keeps a milestone through the trash when it still fits', () => {
    const game = projects.create('Game').id;
    const milestone = tasks.milestones.create(game, alpha);
    const task = tasks.add('A', { projectId: game });
    tasks.setFields(task.id, { milestoneId: milestone.id });
    const kept = tasks.add('B', { projectId: game });
    tasks.setFields(kept.id, { milestoneId: milestone.id });

    const { trashed } = tasks.trash.put([task.id]);
    tasks.milestones.delete(milestone.id);
    tasks.trash.untrash(trashed);

    expect(tasks.get(task.id)).toMatchObject({
      projectId: game,
      milestoneId: null,
    });
  });

  it('restores no milestone past the most a project can hold', () => {
    const game = projects.create('Game').id;
    const first = tasks.milestones.create(game, alpha);
    const gone = tasks.milestones.delete(first.id);
    for (let n = 0; n < MAX_PROJECT_MILESTONES; n++) {
      tasks.milestones.create(game, { ...alpha, name: `M${n}` });
    }
    expect(() =>
      tasks.milestones.restore(gone.milestone, gone.taskIds),
    ).toThrow(/at most/);
  });
});
