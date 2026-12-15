import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import type { ConversationMessage } from '@ariadne/contracts';
import { APICallError, simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createOpenAI } from '@ai-sdk/openai';
import { AiService, type ModelFactory } from '../ai/ai.ts';
import { ArtifactStore } from '../artifacts/store.ts';
import { CommentStore } from '../comments.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { Settings } from '../settings/store.ts';
import { workspaceServer } from '../mcp.ts';
import { Memory } from '../memory.ts';
import { addText, editPage } from '../page-edit.ts';
import { DailyNotes } from '../daily.ts';
import { ProjectStore } from '../projects.ts';
import { TemplateService } from '../templates.ts';
import { PageStore } from '../pages.ts';
import { startHost } from '../server.ts';
import { connectClient } from '../test-client.ts';
import { createHostToken } from '../token.ts';
import { TaskStore } from '../tasks/store.ts';
import { Conversations, type ConversationChange } from './conversations.ts';
import { NO_TOOLS_TEXT } from './provider-reply.ts';
import type { MailAgent } from '../mail/agent.ts';
import { InFlight } from './in-flight.ts';
import { MAX_CALLS } from './reply-tools.ts';
import { ReplyToolsUsed } from '@ariadne/contracts';

const ID = '7f0c4a52-3b1e-4a8e-9d55-2f3c9a1b6e01';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** One model call that says `text` and then calls `calls`, if any. */
function step(
  text: string,
  calls: { name: string; input: unknown }[] = [],
  reason: 'stop' | 'length' = 'stop',
): { stream: ReadableStream<LanguageModelV4StreamPart> } {
  const chunks: LanguageModelV4StreamPart[] = [
    { type: 'stream-start', warnings: [] },
    ...(text
      ? ([
          { type: 'text-start', id: 't' },
          { type: 'text-delta', id: 't', delta: text },
          { type: 'text-end', id: 't' },
        ] as const)
      : []),
    ...calls.map((call, i) => ({
      type: 'tool-call' as const,
      toolCallId: `call-${i}`,
      toolName: call.name,
      input: JSON.stringify(call.input),
    })),
    {
      type: 'finish',
      finishReason: {
        unified: calls.length > 0 ? 'tool-calls' : reason,
        raw: 'x',
      },
      usage,
    },
  ];
  return { stream: simulateReadableStream({ chunks }) };
}

let database: OpenedDatabase;
let pages: PageStore;
let projects: ProjectStore;
let tasks: TaskStore;
let memory: Memory;
let comments: CommentStore;
let service: Conversations | undefined;
let changes: ConversationChange[];

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  projects = new ProjectStore(database.db, pages, tasks);
  memory = new Memory({ db: database.db, pages, tasks });
  comments = new CommentStore(database.db);
  changes = [];
});

afterEach(async () => {
  await service?.close();
  service = undefined;
  database.close();
});

/** Conversations that answer with `model` for every provider. */
function create(
  model: MockLanguageModelV4 | ModelFactory,
  settings?: Settings,
  mail?: MailAgent,
): {
  conversations: Conversations;
  ai: AiService;
  asked: { model: string; url: string }[];
} {
  const asked: { model: string; url: string }[] = [];
  const ai = new AiService({
    db: database.db,
    model: (name, url) => {
      asked.push({ model: name, url });
      return typeof model === 'function' ? model(name, url) : model;
    },
  });
  const artifacts = new ArtifactStore(database.db);
  const templates = new TemplateService(database.db, pages, tasks);
  service = new Conversations({
    settings,
    db: database.db,
    pages,
    projects,
    tasks,
    artifacts,
    comments,
    memory,
    tools: (around) =>
      workspaceServer({
        settings,
        pages,
        projects,
        tasks,
        templates,
        daily: new DailyNotes(database.db, pages, tasks, templates),
        actor: { kind: 'assistant' },
        artifacts,
        comments,
        mail,
        around,
      }),
    ai,
    mail,
    query: () => {
      throw new Error('Claude Code is not used for providers');
    },
    findClaudePath: () => Promise.resolve(undefined),
    now: () => new Date('2026-12-10T09:00:00.000Z'),
  });
  service.onChange((change) => changes.push(change));
  return { conversations: service, ai, asked };
}

function replied(conversations: Conversations): Promise<ConversationMessage> {
  return new Promise((resolve) => {
    const stop = conversations.onChange((change) => {
      if (change.kind === 'message' && change.message.role === 'assistant') {
        stop();
        resolve(change.message);
      }
    });
  });
}

const LOCAL = { provider: 'local', model: 'qwen3:8b' } as const;

describe('the assistant with a local model', () => {
  it('lists only real settings changes and undoes each without overwriting later choices', async () => {
    const settings = new Settings(
      undefined,
      {
        alertSetting: () => ({ minutes: 5 }),
        setAlertSetting: (setting) => setting,
      },
      () => {},
    );
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [{ name: 'get_settings', input: {} }]),
        step('', [
          {
            name: 'change_setting',
            input: { setting: 'theme', value: 'dark' },
          },
          {
            name: 'change_setting',
            input: { setting: 'accent', value: 'blue' },
          },
          {
            name: 'change_setting',
            input: { setting: 'contrast', value: 'standard' },
          },
        ]),
        step('Done.'),
      ],
    });
    const { conversations } = create(model, settings);
    const reply = replied(conversations);
    conversations.send(ID, 'Use dark mode, blue and standard contrast', {
      ai: LOCAL,
    });
    const message = await reply;
    expect(message.error).toBeNull();
    expect(message.changes.map((c) => c.kind)).toEqual([
      'setting-changed',
      'setting-changed',
    ]);
    expect(message.changes[0]?.ref).toMatchObject({
      kind: 'settings',
      id: 'appearance',
    });
    expect(settings.get()).toMatchObject({ theme: 'dark', accent: 'blue' });
    settings.change({ setting: 'accent', value: 'rose' });
    await conversations.undo(message.changes[0]!.id);
    await expect(conversations.undo(message.changes[1]!.id)).rejects.toThrow(
      'changed since',
    );
    expect(settings.get()).toMatchObject({ theme: 'system', accent: 'rose' });
  });

  it('sets up a project with a page and task in one reply, with separate Undo for each', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [
          { name: 'create_project', input: { name: 'Garden', color: 'green' } },
        ]),
        step('', [
          { name: 'create_page', input: { project: 'Garden', title: 'Plan' } },
          {
            name: 'create_task',
            input: { project: 'Garden', title: 'Buy seeds' },
          },
        ]),
        step('Ready.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(
      ID,
      'Set up Garden with a plan and a task to buy seeds',
      { ai: LOCAL },
    );
    const message = await reply;
    expect(message.error).toBeNull();
    const [garden] = projects.list();
    expect(message.changes.map((c) => c.kind)).toEqual([
      'project-created',
      'page-created',
      'task-created',
    ]);
    expect(message.changes[0]!.ref).toEqual({
      kind: 'project',
      id: garden!.id,
      title: 'Garden',
    });
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).toContain(
      garden!.id,
    );
    expect(pages.list()).toMatchObject([
      { projectId: garden!.id, title: 'Plan' },
    ]);
    expect(tasks.list()).toMatchObject([
      { projectId: garden!.id, title: 'Buy seeds' },
    ]);
    await expect(conversations.undo(message.changes[0]!.id)).rejects.toThrow(
      'project is in use',
    );
    for (const change of [...message.changes].reverse())
      await conversations.undo(change.id);
    expect(projects.list()).toEqual([]);
    expect(
      conversations
        .get(ID)
        .messages.at(-1)!
        .changes.every((c) => c.undone),
    ).toBe(true);
  });

  it('undoes a rename and a move without overwriting a later edit', async () => {
    const a = projects.create('First');
    const b = projects.create('Garden', '🌱');
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [
          {
            name: 'update_project',
            input: {
              project: 'Garden',
              name: 'Herbs',
              description: 'Pots',
              goal: 'Grow basil',
              status: 'On track',
              note: 'Planted',
              icon: '🌿',
              color: 'green',
            },
          },
        ]),
        step('', [
          { name: 'move_project', input: { project: 'Herbs', index: 0 } },
        ]),
        step('', [
          { name: 'update_project', input: { project: b.id, name: 'Herbs' } },
        ]),
        step('Done.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Rename and move Garden', { ai: LOCAL });
    const message = await reply;
    expect(message.changes.map((c) => c.kind)).toEqual([
      'project-updated',
      'project-moved',
    ]);
    expect(projects.list().map((p) => p.id)).toEqual([b.id, a.id]);
    expect(projects.get(b.id)).toMatchObject({
      goal: 'Grow basil',
      status: 'On track',
    });
    projects.update(b.id, { description: 'Kitchen' });
    await conversations.undo(message.changes[0]!.id);
    expect(projects.get(b.id)).toMatchObject({
      name: 'Garden',
      description: 'Kitchen',
      goal: '',
      status: undefined,
      icon: '🌱',
      color: null,
    });
    await conversations.undo(message.changes[1]!.id);
    expect(projects.list().map((p) => p.id)).toEqual([a.id, b.id]);
  });

  it('refuses to undo an edit or move that was overtaken', async () => {
    const a = projects.create('A');
    const b = projects.create('B');
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [
          { name: 'update_project', input: { project: 'B', name: 'Bee' } },
        ]),
        step('', [
          { name: 'move_project', input: { project: 'Bee', index: 0 } },
        ]),
        step('Done.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Rename and move B', { ai: LOCAL });
    const { changes } = await reply;
    projects.update(b.id, { name: 'Buzz' });
    projects.move(b.id, 1);
    await expect(conversations.undo(changes[0]!.id)).rejects.toThrow(
      'changed since',
    );
    await expect(conversations.undo(changes[1]!.id)).rejects.toThrow(
      'moved since',
    );
    expect(projects.get(b.id).name).toBe('Buzz');
    expect(projects.list()[0]!.id).toBe(a.id);
  });

  it('keeps later moves and refuses to remove a project with new settings', async () => {
    projects.create('A');
    projects.create('B');
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [{ name: 'create_project', input: { name: 'Garden' } }]),
        step('', [
          { name: 'move_project', input: { project: 'Garden', index: 0 } },
        ]),
        step('Done.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Create Garden and move it first', { ai: LOCAL });
    const { changes } = await reply;
    const id = changes[0]!.ref.id;
    projects.move(id, 1);
    await expect(conversations.undo(changes[1]!.id)).rejects.toThrow(
      'moved since',
    );
    expect(projects.list()[1]!.id).toBe(id);
    projects.update(id, { pinned: true });
    await expect(conversations.undo(changes[0]!.id)).rejects.toThrow(
      'project is in use',
    );
    expect(projects.get(id).pinned).toBe(true);
  });

  it('adds tasks with the workspace tools, each of which can be undone', async () => {
    const epic = tasks.add('Inventory', { kind: 'epic' });
    const model = new MockLanguageModelV4({
      doStream: [
        step('Adding them.', [
          {
            name: 'create_task',
            input: { title: 'Item slots', parent: epic.key },
          },
          {
            name: 'create_task',
            input: { title: 'Stack sizes', parent: epic.key },
          },
          { name: 'create_task', input: { title: 'Drop items' } },
        ]),
        step('Done: three tasks under Inventory.'),
      ],
    });
    const { conversations, asked } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Add three tasks for the inventory epic', {
      ai: LOCAL,
    });
    const message = await reply;

    expect(asked).toEqual([
      { model: 'qwen3:8b', url: 'http://localhost:11434/v1' },
    ]);
    expect(message.error).toBeNull();
    expect(message.text).toBe(
      'Adding them.\n\nDone: three tasks under Inventory.',
    );
    const added = tasks.list().filter((task) => task.kind === 'task');
    expect(added.map((task) => task.title).sort()).toEqual([
      'Drop items',
      'Item slots',
      'Stack sizes',
    ]);
    expect(message.changes.map((change) => change.kind)).toEqual([
      'task-created',
      'task-created',
      'task-created',
    ]);
    // Steps show while it works, like for Claude.
    expect(changes).toContainEqual({
      kind: 'progress',
      conversationId: ID,
      step: 'Creating task “Item slots”',
    });
    expect(conversations.get(ID).conversation.ai).toEqual(LOCAL);

    const undone = await conversations.undo(message.changes[0]!.id);
    expect(undone.message.changes[0]!.undone).toBe(true);
    expect(tasks.list().map((task) => task.title)).not.toContain(
      message.changes[0]!.ref.title.replace(/^T-\d+ /, ''),
    );
  });

  it(
    'answers a memory question from a live reading even without a desktop',
    async () => {
      const model = new MockLanguageModelV4({
        doStream: [
          step('', [{ name: 'app_resource_use', input: {} }]),
          step('Only the background service and its programs are available.'),
        ],
      });
      const token = createHostToken();
      const host = await startHost({
        databasePath: ':memory:',
        port: 0,
        token,
        aiModel: () => model,
      });
      const client = await connectClient(host.url, token);
      try {
        await client.call('conversations.send', {
          id: ID,
          text: 'What is using memory?',
          ai: LOCAL,
        });
        await expect
          .poll(
            () =>
              client.events.find(
                (event) =>
                  event.event === 'conversation.message' &&
                  event.data.message.role === 'assistant',
              ),
            // The reading starts PowerShell on Windows, which can take
            // seconds on a busy machine.
            { timeout: process.platform === 'win32' ? 20_000 : 6000 },
          )
          .toMatchObject({ data: { message: { changes: [], error: null } } });
        const names = model.doStreamCalls[0]!.tools?.map((tool) => tool.name);
        expect(names).toContain('app_resource_use');
        expect(names).not.toContain('recent_diagnostics');
        const prompt = JSON.stringify(model.doStreamCalls[1]!.prompt);
        expect(prompt).toContain('Background service:');
        expect(prompt).toContain('Desktop figures unavailable');
        expect(prompt).toContain('Partial total:');
      } finally {
        client.socket.close();
        await host.close();
      }
    },
    process.platform === 'win32' ? 30_000 : 15_000,
  );

  it('offers the same tools as Claude, without the hidden ones', async () => {
    const model = new MockLanguageModelV4({ doStream: [step('Hi')] });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Hello', {
      ai: LOCAL,
    });
    await reply;
    const offered = (model.doStreamCalls[0]!.tools ?? []).map((t) => t.name);
    expect(offered).toEqual(
      expect.arrayContaining([
        'search_pages',
        'read_page',
        'create_page',
        'move_page',
        'set_page_icon',
        'list_trash',
        'restore_page',
        'page_history',
        'restore_page_version',
        'daily_note',
        'append_to_page',
        'create_task',
        'update_task',
        'create_artifact',
        'add_comment',
        'reply_to_comment',
        'suggest_memory',
      ]),
    );
    expect(offered).not.toContain('delete_page');
    expect(offered).not.toContain('resolve_comment');
    // The same instructions Claude gets, and the question.
    const prompt = JSON.stringify(model.doStreamCalls[0]!.prompt);
    expect(prompt).toContain('You are the assistant in Ariadne');
    expect(prompt).toContain('Hello');
  });

  it('stores the page changes on the reply and undoes them by id', async () => {
    const { id } = pages.create(null, 'Outline');
    pages.delete(id);
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [{ name: 'restore_page', input: { id } }]),
        step('', [{ name: 'set_page_icon', input: { id, icon: '📝' } }]),
        step('', [{ name: 'create_page', input: { template: 'bug-report' } }]),
        step('Done.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(
      ID,
      'Restore Outline, add a memo icon and create a bug report.',
      { ai: LOCAL },
    );
    const message = await reply;
    expect(message.changes.map((c) => c.kind)).toEqual([
      'page-restored',
      'page-icon-changed',
      'page-created',
    ]);
    expect(pages.list().find((p) => p.id === id)?.icon).toBe('📝');
    expect(tasks.list()).toHaveLength(2);
    expect(pages.keepVersion(message.changes[2]!.ref.id)?.author).toBe('ai');
    for (const change of message.changes.toReversed())
      await conversations.undo(change.id);
    expect(tasks.list()).toEqual([]);
    expect(pages.list()).toEqual([]);
    expect(pages.trash.untrash(id)[0]?.icon).toBe('');
  });

  it('lists the pages a reply read, and keeps it off the Memory page', async () => {
    const page = pages.create(null, 'Level design');
    memory.add('Games use Godot.');
    const memoryPage = memory.forPrompt()!.pageId;
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [
          { name: 'read_page', input: { id: page.id } },
          {
            name: 'append_to_page',
            input: { id: memoryPage, markdown: 'Likes Unity.' },
          },
          {
            name: 'add_comment',
            input: { page_id: memoryPage, quote: 'Godot', body: 'Sure?' },
          },
        ]),
        step('Read it.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'What is on the level page?', { ai: LOCAL });
    const message = await reply;
    expect(message.reads).toEqual([
      { kind: 'page', id: page.id, title: 'Level design' },
    ]);
    expect(message.tools).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ label: 'Reading a page', failed: false }),
        expect.objectContaining({ label: 'Editing a page', failed: true }),
      ]),
    );
    expect(message.changes).toEqual([]);
    expect(JSON.stringify(model.doStreamCalls[1]!.prompt)).toContain(
      'Only the user changes a Memory page',
    );
  });

  it('comments on the page it is asked beside, and undoes one', async () => {
    const page = pages.create(null, 'Pitch');
    editPage(pages, page.id, (doc) =>
      addText(doc, 'We are the best.\nNumbers later.', 'end'),
    );
    const comment = (quote: string, body: string) => ({
      name: 'add_comment',
      input: { page_id: page.id, quote, body },
    });
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [
          comment('the best', 'Say why.'),
          comment('Numbers later', 'Give one number now.'),
          ...Array.from({ length: 4 }, (_, i) =>
            comment('We are', `Extra ${i + 1}`),
          ),
        ]),
        step('Left five comments.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Comment on the weak parts', {
      ai: LOCAL,
      page: { id: page.id },
    });
    const message = await reply;
    // Five comments at most; the sixth is refused.
    expect(message.changes.map((c) => c.summary)).toEqual([
      'Commented on “the best” in',
      'Commented on “Numbers later” in',
      'Commented on “We are” in',
      'Commented on “We are” in',
      'Commented on “We are” in',
    ]);
    expect(message.changes[0]).toMatchObject({
      kind: 'comment-added',
      ref: { kind: 'page', id: page.id, title: 'Pitch' },
    });
    expect(comments.list(page.id)).toHaveLength(5);
    const undone = await conversations.undo(message.changes[0]!.id);
    expect(undone.message.changes[0]!.undone).toBe(true);
    expect(
      comments.list(page.id).map((thread) => thread.comments[0]!.body),
    ).toEqual(['Give one number now.', 'Extra 1', 'Extra 2', 'Extra 3']);
  });

  it('keeps a local reply that hit the model length limit', async () => {
    const { conversations } = create(
      new MockLanguageModelV4({
        doStream: async () => step('Halfway', [], 'length'),
      }),
    );
    const reply = replied(conversations);
    conversations.send(ID, 'Hello', {
      ai: { provider: 'local', model: 'gemma3:4b' },
    });
    expect(await reply).toMatchObject({
      text: 'Halfway',
      error: 'The model reached its answer length limit.',
    });
  });

  it('keeps a local reply cut at Ariadne’s own length limit, and says so', async () => {
    const { conversations } = create(
      new MockLanguageModelV4({
        doStream: async () => step('x'.repeat(60_000)),
      }),
    );
    const reply = replied(conversations);
    conversations.send(ID, 'Hello', {
      ai: { provider: 'local', model: 'gemma3:4b' },
    });
    const done = await reply;
    expect(done.text).toHaveLength(50_000);
    expect(done.error).toBe('The reply reached Ariadne’s length limit.');
  });

  it('answers without tools when a local model refuses them, and says so', async () => {
    const refusal = new APICallError({
      message: 'registry.ollama.ai/library/gemma does not support tools',
      url: 'http://localhost:11434/v1/chat/completions',
      requestBodyValues: {},
      statusCode: 400,
      isRetryable: false,
    });
    let calls = 0;
    const model = new MockLanguageModelV4({
      doStream: () => {
        calls += 1;
        if (calls === 1) return Promise.reject(refusal);
        return Promise.resolve(step('Here is what I know.'));
      },
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Hello', {
      ai: { provider: 'local', model: 'gemma3:4b' },
    });
    const message = await reply;
    expect(message.error).toBeNull();
    expect(message.text).toBe(`${NO_TOOLS_TEXT}Here is what I know.`);
    expect(model.doStreamCalls[1]!.tools ?? []).toEqual([]);
  });

  it('sends the tools in a form Chat Completions servers take', async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetch = (_url: unknown, init?: { body?: unknown }) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Promise.resolve(new Response('{}', { status: 400 }));
    };
    const { conversations } = create((name, url) =>
      createOpenAI({ baseURL: url, apiKey: 'local', fetch }).chat(name),
    );
    const reply = replied(conversations);
    conversations.send(ID, 'Hello', { ai: LOCAL });
    expect((await reply).error).toMatch(/failed|answered/);
    const tools = bodies[0]!['tools'] as { function: { name: string } }[];
    expect(tools.map((t) => t.function.name)).toContain('create_task');
  });

  it('caps task changes per reply, as for Claude', async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        step(
          '',
          Array.from({ length: 6 }, (_, i) => ({
            name: 'create_task',
            input: { title: `Task ${i + 1}` },
          })),
        ),
        step('Made five.'),
      ],
    });
    const { conversations } = create(model);
    const reply = replied(conversations);
    conversations.send(ID, 'Make six tasks', { ai: LOCAL });
    const message = await reply;
    expect(message.changes).toHaveLength(5);
    expect(tasks.list()).toHaveLength(5);
  });
});

describe('the stored tool history', () => {
  it('holds as many calls as one reply can make', () => {
    const tools = Array.from({ length: MAX_CALLS }, () => ({
      label: 'Reading a page',
      failed: false,
      newGroup: false,
    }));
    expect(ReplyToolsUsed.safeParse(tools).success).toBe(true);
  });
});

describe('stopping a reply while a tool is still writing', () => {
  /** A mail inbox whose archive commits only when `release` is called. */
  function slowMail() {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let moves = 0;
    let mailStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      mailStarted = resolve;
    });
    const mail = {
      unavailable: () => undefined,
      conversationOf: () => ({ id: 7, subject: 'Invoice' }),
      move: async () => {
        mailStarted();
        await held;
        moves++;
        return { folder: 'Archive', left: 0 };
      },
      undoMove: () => Promise.resolve(),
    } as unknown as MailAgent;
    return { mail, release, started, moves: () => moves };
  }

  it('lists a change that committed after Stop, with its Undo', async () => {
    const { mail, release, started, moves } = slowMail();
    const model = new MockLanguageModelV4({
      doStream: [
        step('', [{ name: 'archive_mail', input: { id: 7 } }]),
        step('Archived.'),
      ],
    });
    const { conversations } = create(model, undefined, mail);
    const reply = replied(conversations);
    conversations.send(ID, 'Archive the invoice', { ai: LOCAL });
    await started;
    const stopped = conversations.stop(ID);
    // Long enough for a reply that did not wait to be saved.
    await new Promise((resolve) => setTimeout(resolve, 30));
    release();
    await stopped;
    const message = await reply;
    expect(moves()).toBe(1);
    expect(message.error).toBe('Stopped.');
    expect(message.changes).toHaveLength(1);
    expect(message.changes[0]).toMatchObject({
      ref: { kind: 'mail', title: 'Invoice' },
    });
    // The same after a restart: the change is stored with the answer.
    expect(
      conversations.get(ID).messages.find((m) => m.role === 'assistant')
        ?.changes,
    ).toHaveLength(1);
  });

  it('starts no tool call once the reply is stopped', async () => {
    const abort = new AbortController();
    const calls = new InFlight(abort.signal);
    const hook = calls.around((_name, _args, run) => run());
    const run = () => 'wrote';
    expect(hook('create_task', {}, run)).toBe('wrote');
    abort.abort();
    expect(() => hook('create_task', {}, run)).toThrow('stopped');
  });
});
