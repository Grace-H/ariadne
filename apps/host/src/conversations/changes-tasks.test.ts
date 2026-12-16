import { PAGE_CONTENT_FIELD } from '@ariadne/contracts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { typicalMsAsync } from '../../../../test-fixtures/timing.ts';
import { toMarkdown } from '../markdown/write.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { DailyNotes } from '../daily.ts';
import { TemplateService } from '../templates.ts';
import { fromMarkdown } from '../markdown/parse.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import { ArtifactStore } from '../artifacts/store.ts';
import { CommentStore } from '../comments.ts';
import { FileStore } from '../files/store.ts';
import { Undo, recordChanges, type NewChange } from './changes.ts';
import { undoChange } from './undo.ts';

// Updates of several tasks and of descriptions by the assistant, and their
// Undo. The other changes are in changes.test.ts.
let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;
let artifacts: ArtifactStore;
let comments: CommentStore;
let files: FileStore;
let recorded: NewChange[];
let client: Client;
/** What the user is asked, and what they answer. */
let asked: { title: string; detail: string }[];
let answer: 'allowed' | 'declined' | 'unanswered';

beforeEach(async () => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  artifacts = new ArtifactStore(database.db);
  comments = new CommentStore(database.db);
  files = new FileStore(database.db);
  recorded = [];
  asked = [];
  answer = 'allowed';
  const templates = new TemplateService(database.db, pages, tasks);
  const server = workspaceServer({
    actor: { kind: 'assistant' },
    projects: new ProjectStore(database.db, pages, tasks),
    templates,
    daily: new DailyNotes(database.db, pages, tasks, templates),
    pages,
    tasks,
    artifacts,
    comments,
    files: (id) => files.info(id),
    ask: async (request) => {
      asked.push(request);
      return answer;
    },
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

/** Takes back the last recorded change. */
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

describe('updating several tasks and descriptions', () => {
  it('changes 100 tasks in one fast call and undoes the whole reply entry', async () => {
    const targets = Array.from(
      { length: 100 },
      (_, i) => tasks.add(`Task ${i}`).key,
    );
    let date = '2027-01-02';
    const elapsed = await typicalMsAsync(async () => {
      date = date === '2027-01-02' ? '2027-01-03' : '2027-01-02';
      const result = await call('update_tasks', {
        tasks: targets,
        due_date: date,
      });
      expect(result.isError).toBeFalsy();
    }, 3);
    // About 370 ms alone on four cores; the bound only catches a slowdown
    // of several times, as other suites run beside this one.
    expect(elapsed).toBeLessThan(3000);
    expect(recorded).toHaveLength(4);
    expect(tasks.all().every((t) => t.dueDate === '2027-01-02')).toBe(true);
    undoLast();
    expect(tasks.all().every((t) => t.dueDate === '2027-01-03')).toBe(true);
    for (const refs of [[], [...targets, 'T-1'], ['T-1', 'T-999']])
      expect(
        (await call('update_tasks', { tasks: refs, status: 'done' })).isError,
      ).toBe(true);
    expect(recorded).toHaveLength(4);
    expect(asked.length).toBeGreaterThan(0);
  });

  it('asks the user before a big or sweeping bulk change, and goes no further when they say no', async () => {
    const many = Array.from({ length: 26 }, (_, i) => tasks.add(`Task ${i}`));
    const keys = many.map((t) => t.key);
    answer = 'declined';
    for (const args of [
      { tasks: keys, priority: 'high' },
      { tasks: keys.slice(0, 2), description: 'Everything is new' },
    ]) {
      const result = await call('update_tasks', args);
      expect(result.isError).toBe(true);
    }
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatchObject({ title: 'Change 26 tasks?' });
    expect(asked[0]?.detail).toContain('priority');
    expect(tasks.all().every((t) => t.priority === 'none')).toBe(true);
    expect(recorded).toHaveLength(0);
    answer = 'unanswered';
    expect(
      (await call('update_tasks', { tasks: keys, priority: 'high' })).isError,
    ).toBe(true);
    // A few tasks and no description replaced: no question.
    asked = [];
    answer = 'declined';
    const small = await call('update_tasks', {
      tasks: keys.slice(0, 3),
      priority: 'high',
    });
    expect(small.isError).toBeFalsy();
    expect(asked).toEqual([]);
  });

  it('says what each task has after a bulk change, and which stayed as they were', async () => {
    const a = tasks.add('A', { priority: 'high' });
    const b = tasks.add('B');
    const result = await call('update_tasks', {
      tasks: [a.key, b.key],
      priority: 'high',
      status: 'doing',
    });
    const reply = JSON.stringify(result.content);
    expect(reply).toContain('Changed 2 of 2 tasks');
    expect(reply).toContain(`${a.key} now: Doing, priority: high`);
    expect(reply).toContain(`${b.key} now: Doing, priority: high`);
    const again = JSON.stringify(
      (await call('update_tasks', { tasks: [a.key], status: 'doing' })).content,
    );
    expect(again).toContain(`${a.key} is unchanged`);
    const missing = await call('update_tasks', {
      tasks: [a.key],
      status: 'No such status',
    });
    expect(missing.isError).toBe(true);
    expect(tasks.get(a.id).status).toBe('doing');
  });

  it('refuses descriptions too large for one Undo, and names the limit', async () => {
    const big = [tasks.add('One'), tasks.add('Two')];
    for (const task of big)
      tasks.writeDescription(task.id, (doc) => {
        const content = doc.getXmlFragment(PAGE_CONTENT_FIELD);
        content.insert(content.length, fromMarkdown('x'.repeat(600_000)));
      });
    const result = await call('update_tasks', {
      tasks: big.map((t) => t.key),
      append_description: 'More',
    });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain('more than one Undo');
    expect(recorded).toHaveLength(0);
  });

  it('undoes Markdown replacement and append while keeping later edits', async () => {
    const task = tasks.add('Plan');
    const body = () => tasks.readDescription(task.id, (doc) => toMarkdown(doc));
    await call('update_task', { task: task.key, description: '**First**' });
    await call('update_task', { task: task.key, append_description: 'Second' });
    expect(body()).toContain('**First**');
    expect(body()).toContain('Second');
    await call('update_task', { task: task.key, description: 'New' });
    expect(body().trim()).toBe('New');
    tasks.writeDescription(task.id, (doc) => {
      const content = doc.getXmlFragment(PAGE_CONTENT_FIELD);
      content.insert(content.length, fromMarkdown('Later'));
    });
    undoLast();
    expect(body()).toContain('**First**');
    expect(body()).toContain('Second');
    expect(body()).toContain('Later');
    expect(body()).not.toContain('New');
    expect(
      (
        await call('update_task', {
          task: task.key,
          description: '',
          append_description: 'X',
        })
      ).isError,
    ).toBe(true);
    await call('update_task', { task: task.key, description: '' });
    expect(body().trim()).toBe('');
    undoLast();
    expect(body()).toContain('Later');
  });

  it('keeps the hierarchy in a bulk project move and restores descriptions and sprints together', async () => {
    const project = new ProjectStore(database.db, pages, tasks).create('Game');
    const sprint = tasks.sprints.create({
      name: 'First',
      startDate: '2027-01-01',
      endDate: '2027-01-07',
    });
    const parent = tasks.add('Main', { status: 'doing' });
    const child = tasks.add('Part', { parentId: parent.id });
    const result = await call('update_tasks', {
      tasks: [child.id, parent.key, child.key],
      project: 'Game',
      sprint: sprint.id,
      append_description: 'Note',
      priority: 'high',
    });
    expect(result.isError).toBeFalsy();
    expect(recorded).toHaveLength(1);
    expect(tasks.get(child.id).parentId).toBe(parent.id);
    for (const t of tasks.all()) {
      expect(t).toMatchObject({
        projectId: project.id,
        sprintId: sprint.id,
        priority: 'high',
      });
      expect(tasks.readDescription(t.id, (doc) => toMarkdown(doc)).trim()).toBe(
        'Note',
      );
    }
    tasks.setFields(child.id, { priority: 'low' });
    undoLast();
    expect(tasks.get(child.id).priority).toBe('low');
    for (const t of tasks.all()) {
      expect(t).toMatchObject({ projectId: null, sprintId: null });
      expect(tasks.readDescription(t.id, (doc) => toMarkdown(doc)).trim()).toBe(
        '',
      );
    }
    await call('update_task', {
      task: parent.key,
      project: project.id,
      sprint: sprint.id,
    });
    expect(tasks.get(parent.id)).toMatchObject({
      projectId: project.id,
      sprintId: sprint.id,
    });
    undoLast();
    expect(tasks.get(parent.id)).toMatchObject({
      projectId: null,
      sprintId: null,
    });
  });

  it('rolls back earlier writes when the last task refuses the change', async () => {
    const first = tasks.add('First');
    const epic = tasks.add('Epic', { kind: 'epic' });
    const sprint = tasks.sprints.create({
      name: 'First',
      startDate: '2027-01-01',
      endDate: '2027-01-07',
    });
    const result = await call('update_tasks', {
      tasks: [first.key, epic.key],
      sprint: sprint.id,
      description: 'New',
    });
    expect(result.isError).toBe(true);
    expect(tasks.get(first.id).sprintId).toBeNull();
    expect(
      tasks.readDescription(first.id, (doc) => toMarkdown(doc)).trim(),
    ).toBe('');
    expect(recorded).toHaveLength(0);
  });
});
