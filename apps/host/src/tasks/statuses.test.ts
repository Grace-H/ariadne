import { activityChangeText } from '@ariadne/contracts';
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

/** A project's statuses by name, in board order. */
const names = (projectId: string) =>
  tasks.statuses.list(projectId).map((s) => s.name);

/** The status of a project by name. */
const named = (projectId: string, name: string) => {
  const found = tasks.statuses.list(projectId).find((s) => s.name === name);
  if (!found) throw new Error(`No status ${name}`);
  return found;
};

describe('a project’s own statuses', () => {
  it('has none until it customizes, and tasks show no status id', () => {
    const game = projects.create('Game').id;
    const task = tasks.create('A', 'doing', undefined, { projectId: game });
    expect(tasks.statuses.list(game)).toEqual([]);
    expect(task.statusId).toBeUndefined();
  });

  it('starts from the built-in three and keeps every task where it was', () => {
    const game = projects.create('Game').id;
    const a = tasks.create('A', 'todo', undefined, { projectId: game });
    const b = tasks.create('B', 'doing', undefined, { projectId: game });
    const c = tasks.create('C', 'done', undefined, { projectId: game });
    const other = tasks.create('Elsewhere', 'doing');

    tasks.statuses.customize(game);

    expect(names(game)).toEqual(['To do', 'Doing', 'Done']);
    for (const task of [a, b, c]) {
      const now = tasks.get(task.id);
      expect(now.status).toBe(task.status);
      expect(now.statusId).toBe(
        named(
          game,
          { todo: 'To do', doing: 'Doing', done: 'Done' }[task.status],
        ).id,
      );
    }
    expect(tasks.get(other.id).statusId).toBeUndefined();
    // A second call changes nothing.
    const before = tasks.statuses.list(game);
    tasks.statuses.customize(game);
    expect(tasks.statuses.list(game)).toEqual(before);
  });

  it('adds statuses in their group, renames, recolours and reorders them', () => {
    const game = projects.create('Game').id;
    tasks.statuses.create({
      projectId: game,
      name: 'Cancelled',
      kind: 'canceled',
    });
    tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    tasks.statuses.create({
      projectId: game,
      name: 'Backlog',
      kind: 'backlog',
    });
    expect(names(game)).toEqual([
      'Backlog',
      'To do',
      'Doing',
      'In review',
      'Done',
      'Cancelled',
    ]);

    const review = named(game, 'In review');
    tasks.statuses.update(review.id, { name: 'Review', color: 'purple' });
    expect(tasks.statuses.get(review.id)).toMatchObject({
      name: 'Review',
      color: 'purple',
    });
    tasks.statuses.move(review.id, 0);
    expect(names(game)).toEqual([
      'Backlog',
      'To do',
      'Review',
      'Doing',
      'Done',
      'Cancelled',
    ]);
    // A status stays in its group however far it is moved.
    tasks.statuses.move(review.id, 99);
    expect(names(game).indexOf('Review')).toBe(3);
  });

  it('refuses a name another status has, and too many statuses', () => {
    const game = projects.create('Game').id;
    tasks.statuses.customize(game);
    expect(() =>
      tasks.statuses.create({
        projectId: game,
        name: 'doing',
        kind: 'started',
      }),
    ).toThrow(/called doing/);
    const done = named(game, 'Done');
    expect(() => tasks.statuses.update(done.id, { name: 'TO DO' })).toThrow(
      /called TO DO/,
    );
    for (let at = 0; at < 27; at += 1)
      tasks.statuses.create({
        projectId: game,
        name: `S${at}`,
        kind: 'started',
      });
    expect(() =>
      tasks.statuses.create({
        projectId: game,
        name: 'One more',
        kind: 'started',
      }),
    ).toThrow(/30 statuses at most/);
  });
});

describe('moving tasks between statuses', () => {
  it('counts the index among the tasks in the status, not the stage', () => {
    const game = projects.create('Game').id;
    const review = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    const doing = named(game, 'Doing');
    const make = (title: string) =>
      tasks.create(title, 'todo', undefined, { projectId: game }).id;
    const [a, b, c, d] = [make('a'), make('b'), make('c'), make('d')] as [
      string,
      string,
      string,
      string,
    ];
    tasks.move(a, { status: 'doing', statusId: doing.id });
    tasks.move(b, { status: 'doing', statusId: review.id });
    tasks.move(c, { status: 'doing', statusId: doing.id });
    tasks.move(d, { status: 'doing', statusId: review.id, index: 0 });

    const order = (statusId: string) =>
      tasks
        .list()
        .filter((t) => t.statusId === statusId)
        .sort((x, y) => x.position - y.position)
        .map((t) => t.title);
    expect(order(review.id)).toEqual(['d', 'b']);
    expect(order(doing.id)).toEqual(['a', 'c']);
    expect(tasks.get(d).status).toBe('doing');
    expect(tasks.indexOf(b)).toBe(1);

    // To the middle of the other status, past tasks of a status that isn't it.
    tasks.move(a, { status: 'doing', statusId: review.id, index: 1 });
    expect(order(review.id)).toEqual(['d', 'a', 'b']);
  });

  it('sets the stage from the status, and finishing sets doneAt', () => {
    const game = projects.create('Game').id;
    const cancelled = tasks.statuses.create({
      projectId: game,
      name: 'Cancelled',
      kind: 'canceled',
    });
    const task = tasks.create('A', 'todo', undefined, { projectId: game });
    const moved = tasks.move(task.id, {
      status: 'done',
      statusId: cancelled.id,
      index: 0,
    });
    expect(moved[0]).toMatchObject({
      status: 'done',
      statusId: cancelled.id,
    });
    expect(moved[0]?.doneAt).not.toBeNull();
  });

  it('refuses a status of another project or of another stage', () => {
    const game = projects.create('Game').id;
    const other = projects.create('Other').id;
    const theirs = tasks.statuses.create({
      projectId: other,
      name: 'Theirs',
      kind: 'started',
    });
    const task = tasks.create('A', 'todo', undefined, { projectId: game });
    tasks.statuses.customize(game);
    expect(() =>
      tasks.move(task.id, { status: 'doing', statusId: theirs.id, index: 0 }),
    ).toThrow(/another project/);
    expect(() =>
      tasks.move(task.id, {
        status: 'done',
        statusId: named(game, 'Doing').id,
        index: 0,
      }),
    ).toThrow(/not a done status/);
  });

  it('takes the project’s first status of the stage when only a stage is given', () => {
    const game = projects.create('Game').id;
    tasks.statuses.create({
      projectId: game,
      name: 'Backlog',
      kind: 'backlog',
    });
    const task = tasks.create('A', 'todo', undefined, { projectId: game });
    expect(task.statusId).toBe(named(game, 'To do').id);
    const moved = tasks.move(task.id, { status: 'doing' })[0];
    expect(moved?.statusId).toBe(named(game, 'Doing').id);
  });

  it('starts a new task in the status asked for', () => {
    const game = projects.create('Game').id;
    const review = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    const task = tasks.add('A', { projectId: game, statusId: review.id });
    expect(task).toMatchObject({ status: 'doing', statusId: review.id });
  });

  it('leaves a status behind when the task goes to another project', () => {
    const game = projects.create('Game').id;
    const other = projects.create('Other').id;
    const review = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    const task = tasks.create('A', 'todo', undefined, { projectId: game });
    tasks.move(task.id, { status: 'doing', statusId: review.id });
    const moved = tasks.setFields(task.id, { projectId: other });
    expect(moved.status).toBe('doing');
    expect(moved.statusId).toBeUndefined();
    // And back: it is in the status it left, as taking back a move should.
    const back = tasks.setFields(task.id, { projectId: game });
    expect(back.statusId).toBe(review.id);
  });
});

describe('removing a status', () => {
  it('moves its tasks to the status chosen, and refuses the last of a kind', () => {
    const game = projects.create('Game').id;
    const review = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    const doing = named(game, 'Doing');
    const a = tasks.create('a', 'todo', undefined, { projectId: game });
    const b = tasks.create('b', 'todo', undefined, { projectId: game });
    tasks.move(a.id, { status: 'doing', statusId: review.id });
    tasks.move(b.id, { status: 'doing', statusId: doing.id });

    expect(() => tasks.statuses.remove(doing.id, doing.id)).toThrow(/another/);
    const removed = tasks.statuses.remove(review.id, doing.id);
    expect(removed.taskIds).toEqual([a.id]);
    expect(names(game)).toEqual(['To do', 'Doing', 'Done']);
    expect(tasks.get(a.id).statusId).toBe(doing.id);
    // Moved to the end of the status it went to.
    expect(tasks.indexOf(a.id)).toBe(1);

    expect(() =>
      tasks.statuses.remove(named(game, 'Done').id, doing.id),
    ).toThrow(/at least one Completed/);
    expect(() =>
      tasks.statuses.remove(doing.id, named(game, 'To do').id),
    ).toThrow(/at least one Started/);
  });

  it('puts tasks in another stage when it is the status that held them', () => {
    const game = projects.create('Game').id;
    const cancelled = tasks.statuses.create({
      projectId: game,
      name: 'Cancelled',
      kind: 'canceled',
    });
    const task = tasks.create('a', 'todo', undefined, { projectId: game });
    tasks.move(task.id, { status: 'done', statusId: cancelled.id });
    tasks.statuses.remove(cancelled.id, named(game, 'To do').id);
    expect(tasks.get(task.id)).toMatchObject({
      status: 'todo',
      doneAt: null,
      statusId: named(game, 'To do').id,
    });
  });

  it('is taken back with its tasks', () => {
    const game = projects.create('Game').id;
    const review = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    const task = tasks.create('a', 'todo', undefined, { projectId: game });
    tasks.move(task.id, { status: 'doing', statusId: review.id });
    const removed = tasks.statuses.remove(review.id, named(game, 'Doing').id);

    tasks.statuses.restore(removed);
    expect(names(game)).toEqual(['To do', 'Doing', 'In review', 'Done']);
    expect(tasks.get(task.id).statusId).toBe(review.id);
    expect(() => tasks.statuses.restore(removed)).toThrow(/back already/);
  });

  it('goes with its project, and the project’s tasks keep their stage', () => {
    const game = projects.create('Game').id;
    const task = tasks.create('a', 'doing', undefined, { projectId: game });
    tasks.statuses.customize(game);
    projects.delete(game);
    expect(tasks.statuses.list()).toEqual([]);
    expect(tasks.get(task.id).statusId).toBeUndefined();
    expect(tasks.get(task.id).status).toBe('doing');
  });
});

describe('telling clients and the activity', () => {
  it('announces every change as a change to tasks', () => {
    const game = projects.create('Game').id;
    changes.length = 0;
    tasks.statuses.customize(game);
    const made = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    tasks.statuses.update(made.id, { color: 'red' });
    expect(changes.filter((c) => c.kind === 'list')).toHaveLength(3);
    expect(tasks.changes).toBeDefined();
  });

  it('notes a move between statuses by their names', () => {
    const game = projects.create('Game').id;
    const review = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    const task = tasks.create('a', 'todo', undefined, { projectId: game });
    tasks.move(task.id, { status: 'doing', statusId: review.id });
    const [latest] = tasks.activity.list(task.id).entries;
    const change = latest?.changes.find((c) => c.field === 'projectStatus');
    expect(change && activityChangeText(change, (day) => day)).toBe(
      'moved it from To do to In review',
    );
    expect(latest?.changes.some((c) => c.field === 'status')).toBe(false);
  });

  it('puts a trashed task back in its own status and place', () => {
    const game = projects.create('Game').id;
    tasks.statuses.customize(game);
    const review = tasks.statuses.create({
      projectId: game,
      name: 'In review',
      kind: 'started',
    });
    const make = (title: string, statusId?: string) =>
      tasks.create(title, 'todo', undefined, {
        projectId: game,
        ...(statusId ? { statusId } : {}),
      });
    make('Plain doing', named(game, 'Doing').id);
    const a = make('A', review.id);
    const b = make('B', review.id);
    make('C', review.id);
    const trashed = tasks.trash.put([b.id]);
    tasks.trash.untrash(trashed.deleted);
    const order = tasks
      .list()
      .filter((t) => t.statusId === review.id)
      .map((t) => t.title);
    expect(order).toEqual(['A', 'B', 'C']);
    expect(tasks.get(a.id).statusId).toBe(review.id);
  });
});
