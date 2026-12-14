import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { Databases } from '../databases/databases.ts';
import { workspaceServer } from '../mcp.ts';
import { DailyNotes } from '../daily.ts';
import { TemplateService } from '../templates.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import { ArtifactStore } from '../artifacts/store.ts';
import { CommentStore } from '../comments.ts';
import { FileStore } from '../files/store.ts';
import { Undo, recordChanges, type NewChange } from './changes.ts';
import { undoChange } from './undo.ts';

let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;
let databases: Databases;
let artifacts: ArtifactStore;
let comments: CommentStore;
let recorded: NewChange[];
let client: Client;
let game: string;

beforeEach(async () => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  artifacts = new ArtifactStore(database.db);
  comments = new CommentStore(database.db);
  const files = new FileStore(database.db);
  databases = new Databases(database.db, pages, tasks);
  const projects = new ProjectStore(database.db, pages, tasks);
  game = projects.create('Game', '🎮').id;
  recorded = [];
  const templates = new TemplateService(database.db, pages, tasks);
  const server = workspaceServer({
    actor: { kind: 'assistant' },
    projects,
    templates,
    daily: new DailyNotes(database.db, pages, tasks, templates),
    pages,
    tasks,
    artifacts,
    comments,
    files: (id) => files.info(id),
    around: recordChanges({ pages, tasks, artifacts, comments }, (change) =>
      recorded.push(change),
    ),
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
});

afterEach(async () => {
  await client.close();
  pages.flushHistory();
  database.close();
});

const call = (name: string, args: Record<string, unknown>) =>
  client.callTool({ name, arguments: args });

const addTask = (title: string) => tasks.add(title, { projectId: game });

function undoLast(): void {
  const change = recorded.at(-1)!;
  void undoChange(
    { db: database.db, pages, tasks, artifacts, comments },
    {
      targetId: change.ref.id,
      undo: Undo.parse(JSON.parse(JSON.stringify(change.undo))),
    },
  );
}

const points = () =>
  databases.rows.addProperty(game, { name: 'Points', type: 'number' });

describe('undoing the assistant’s task property changes', () => {
  it('records and undoes an update of only a property', async () => {
    const field = points();
    const task = addTask('Port');
    tasks.setFields(task.id, { fieldValues: { [field.id]: 3 } });
    await call('update_task', { task: task.key, fields: { Points: 55 } });
    expect(tasks.get(task.id).fieldValues[field.id]).toBe(55);
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      summary: 'Changed properties of',
      undo: {
        kind: 'task-updated',
        tasks: [
          {
            id: task.id,
            before: { fieldValues: { [field.id]: 3 } },
            after: { fieldValues: { [field.id]: 55 } },
          },
        ],
      },
    });
    undoLast();
    expect(tasks.get(task.id).fieldValues[field.id]).toBe(3);
  });

  it('undoes a title and a property together', async () => {
    const field = points();
    const task = addTask('Port');
    await call('update_task', {
      task: task.key,
      title: 'Port it',
      fields: { Points: 8 },
    });
    expect(recorded.at(-1)?.summary).toBe('Changed title and properties of');
    undoLast();
    expect(tasks.get(task.id)).toMatchObject({
      title: 'Port',
      fieldValues: {},
    });
    expect(field.id in tasks.get(task.id).fieldValues).toBe(false);
  });

  it('puts back a value the assistant cleared', async () => {
    const field = points();
    const task = addTask('Port');
    tasks.setFields(task.id, { fieldValues: { [field.id]: 5 } });
    await call('update_task', { task: task.key, fields: { Points: null } });
    expect(tasks.get(task.id).fieldValues).toEqual({});
    expect(recorded.at(-1)?.undo).toMatchObject({
      tasks: [{ before: { fieldValues: { [field.id]: 5 } } }],
    });
    undoLast();
    expect(tasks.get(task.id).fieldValues[field.id]).toBe(5);
  });

  it('leaves a value the user changed since', async () => {
    const field = points();
    const other = databases.rows.addProperty(game, {
      name: 'Hours',
      type: 'number',
    });
    const task = addTask('Port');
    await call('update_task', {
      task: task.key,
      fields: { Points: 8, Hours: 2 },
    });
    tasks.setFields(task.id, { fieldValues: { [field.id]: 13 } });
    undoLast();
    const values = tasks.get(task.id).fieldValues;
    expect(values[field.id]).toBe(13);
    expect(values[other.id]).toBeUndefined();
  });

  it('skips a property deleted since and undoes the rest', async () => {
    const field = points();
    const other = databases.rows.addProperty(game, {
      name: 'Hours',
      type: 'number',
    });
    const task = addTask('Port');
    await call('update_task', {
      task: task.key,
      title: 'Port it',
      fields: { Points: 8, Hours: 2 },
    });
    databases.properties.delete(field.id);
    undoLast();
    expect(tasks.get(task.id)).toMatchObject({
      title: 'Port',
      fieldValues: {},
    });
    expect(other.id in tasks.get(task.id).fieldValues).toBe(false);
  });

  it('takes back a relation, and the other side that followed', async () => {
    const releases = pages.create(null, 'Releases').id;
    pages.setDatabase(releases, true);
    const beta = pages.create(releases, 'Beta').id;
    const release = databases.rows.addProperty(game, {
      name: 'Release',
      type: 'relation',
      relation: { to: 'database', databaseId: releases, twoWay: true },
    });
    const links = release.options.relation;
    const backId = links?.to === 'database' ? (links.partnerId ?? '') : '';
    const task = addTask('Port');
    await call('update_task', { task: task.key, fields: { Release: [beta] } });
    expect(databases.rows.row(beta)?.values[backId]).toEqual([task.id]);
    expect(recorded).toHaveLength(1);
    undoLast();
    expect(tasks.get(task.id).fieldValues[release.id]).toBeUndefined();
    expect(databases.rows.row(beta)?.values[backId]).toBeUndefined();
  });

  it('takes back a relation between tasks, the partner task too', async () => {
    const after = databases.rows.addProperty(game, {
      name: 'After',
      type: 'relation',
      relation: { to: 'tasks', projectId: game, twoWay: true },
    });
    const a = addTask('A');
    const b = addTask('B');
    await call('update_task', { task: a.key, fields: { After: [b.key] } });
    const partner = tasks.get(b.id).fieldValues;
    const change = recorded.at(-1)!;
    // Every task whose values changed is in the record.
    expect(
      (change.undo as { tasks: { id: string }[] }).tasks.map((t) => t.id),
    ).toEqual(expect.arrayContaining([a.id]));
    undoLast();
    expect(tasks.get(a.id).fieldValues[after.id]).toBeUndefined();
    expect(tasks.get(b.id).fieldValues).not.toEqual(partner);
    expect(Object.values(tasks.get(b.id).fieldValues)).toEqual([]);
  });
});
