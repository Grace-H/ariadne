import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import { AssistantPromptStore } from './assistant-prompts.ts';
import { ConversationSearch } from './search.ts';
import { ConversationStore } from './store.ts';

let database: OpenedDatabase;
let store: ConversationStore;
let client: Client;
let pages: PageStore;
let projects: ProjectStore;
let protectedId: string;

beforeEach(async () => {
  database = openDatabase(':memory:');
  store = new ConversationStore(
    database.db,
    () => new Date('2026-12-10T09:00:00.000Z'),
  );
  pages = new PageStore(database.db);
  const tasks = new TaskStore(database.db);
  projects = new ProjectStore(database.db, pages, tasks);
  protectedId = pages.create(null, 'Instructions').id;
  const server = workspaceServer({
    pages,
    userOnly: (id) =>
      id === protectedId ? 'Only you can change Instructions.' : undefined,
    conversationAnswers: store,
    projects,
    tasks,
    assistantPrompts: new AssistantPromptStore(database.db),
    conversationSearch: new ConversationSearch(database.db),
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
});
afterEach(async () => {
  await client.close();
  database.close();
});

const ID = '00000000-0000-4000-8000-00000000000c';

async function find(args: Record<string, unknown>): Promise<string> {
  const result = (await client.callTool({
    name: 'find_conversations',
    arguments: args,
  })) as { content: { text: string }[] };
  return result.content[0]?.text ?? '';
}

describe('find_conversations', () => {
  it('finds conversations by words, with the line that matched', async () => {
    store.create(ID, 'Rope [knots]');
    const answer = store.append(ID, {
      role: 'assistant',
      text: 'A bowline\nholds a loop.',
      reads: [],
      changes: [],
      memory: [],
      error: null,
    });
    expect(await find({ query: 'loop' })).toBe(
      `- [Rope \\[knots\\]](ariadne:conversation/${ID}) · active 2026-12-10T09:00:00.000Z\n  message_id: ${answer.id} · A bowline holds a **loop**.`,
    );
    expect(await find({})).toMatch(/^- \[Rope/);
    expect(await find({ query: 'hitch' })).toBe(
      'No conversations match “hitch”.',
    );
    expect(await find({ after: '2026-12-11' })).toBe(
      'No conversations in those days.',
    );
  });
});

describe('save_answer_to_page', () => {
  let messageId: number;
  function message(role: 'assistant' | 'user', text: string) {
    return store.append(ID, {
      role,
      text,
      reads: [],
      changes: [],
      memory: [],
      error: null,
    }).id;
  }

  beforeEach(() => {
    store.create(ID, 'Knots');
    messageId = message('assistant', 'Tie a **bowline**.');
  });

  function save(target: Record<string, unknown>) {
    return client.callTool({
      name: 'save_answer_to_page',
      arguments: { conversation_id: ID, message_id: messageId, ...target },
    });
  }

  async function read(id: string) {
    const result = await client.callTool({
      name: 'read_page',
      arguments: { id },
    });
    return result.content;
  }

  const saved = `From [Knots](ariadne:conversation/${ID})\n\nTie a **bowline**.`;

  it('creates a page and returns its id with the linked answer saved', async () => {
    const result = await save({ new_page_title: 'Rope' });
    const page = pages.list().find((p) => p.title === 'Rope')!;
    expect(result.content).toEqual([
      {
        type: 'text',
        text: `Saved the answer to [Rope](ariadne:page/${page.id}) (new page, at the top level of the workspace).`,
      },
    ]);
    expect(await read(page.id)).toEqual([
      { type: 'text', text: `# Rope\n\n${saved}` },
    ]);
  });

  it('uses the requested project only for new pages', async () => {
    const project = projects.create('Sailing');
    const result = await save({ new_page_title: 'Rope', project: 'Sailing' });
    const page = pages.list().find((p) => p.title === 'Rope')!;
    expect(page.projectId).toBe(project.id);
    expect(JSON.stringify(result.content)).toContain('top level of ');
    expect(JSON.stringify(result.content)).toContain('Sailing');
    expect((await save({ page_id: page.id, project: 'Sailing' })).isError).toBe(
      true,
    );
  });

  it('appends after existing content', async () => {
    const { id } = pages.create(null, 'Rope');
    await client.callTool({
      name: 'append_to_page',
      arguments: { id, markdown: 'Notes' },
    });
    expect((await save({ page_id: id })).isError).toBeFalsy();
    expect(await read(id)).toEqual([
      { type: 'text', text: `# Rope\n\nNotes\n\n${saved}` },
    ]);
  });

  it('appends again when the same answer is saved twice', async () => {
    const { id } = pages.create(null, 'Rope');
    await save({ page_id: id });
    await save({ page_id: id });
    expect(await read(id)).toEqual([
      { type: 'text', text: `# Rope\n\n${saved}\n\n${saved}` },
    ]);
  });

  it('is not offered without a conversation store', async () => {
    const server = workspaceServer({
      pages,
      tasks: new TaskStore(database.db),
    });
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    const bare = new Client({ name: 'test', version: '1' });
    await Promise.all([server.connect(serverSide), bare.connect(clientSide)]);
    const { tools } = await bare.listTools();
    expect(tools.map((t) => t.name)).not.toContain('save_answer_to_page');
    await bare.close();
  });

  it('refuses missing or conflicting targets and protected pages', async () => {
    const before = await read(protectedId);
    for (const target of [
      {},
      { page_id: protectedId, new_page_title: 'Rope' },
      { new_page_title: '  ' },
      { page_id: ID },
      { page_id: protectedId },
    ]) {
      expect((await save(target)).isError).toBe(true);
    }
    expect(await read(protectedId)).toEqual(before);
    expect(pages.list()).toHaveLength(1);
  });

  it('rejects mismatched, missing, empty and user messages before creating a page', async () => {
    for (const wrong of [
      { conversation_id: protectedId },
      { message_id: 999 },
      { message_id: message('assistant', ' ') },
      { message_id: message('user', 'How?') },
    ]) {
      expect((await save({ new_page_title: 'Rope', ...wrong })).isError).toBe(
        true,
      );
    }
    expect(pages.list()).toHaveLength(1);
  });
});

it('lists the saved Assistant questions through a read-only tool, including later additions', async () => {
  const prompts = new AssistantPromptStore(database.db);
  const item = {
    name: 'Explain',
    text: 'Explain {cursor}',
    ai: { provider: 'gemini' as const },
  };
  prompts.change({ kind: 'add', ...item });
  const tools = (await client.listTools()).tools.filter((t) =>
    t.name.includes('saved_questions'),
  );
  expect(tools).toMatchObject([
    { name: 'list_saved_questions', annotations: { readOnlyHint: true } },
  ]);
  expect(
    await client.callTool({ name: 'list_saved_questions', arguments: {} }),
  ).toMatchObject({
    content: [{ type: 'text', text: JSON.stringify([item]) }],
  });
});
