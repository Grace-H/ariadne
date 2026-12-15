import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeEnv, type RunQuery } from '../claude-code/claude-code.ts';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { Memory } from '../memory.ts';
import { PageStore } from '../pages.ts';
import { Runs } from '../runs/tracker.ts';
import { TaskStore } from '../tasks/store.ts';
import { AiService } from '../ai/ai.ts';
import { ArtifactStore } from '../artifacts/store.ts';
import { CommentStore } from '../comments.ts';
import { Conversations } from './conversations.ts';

const ID = '7f0c4a52-3b1e-4a8e-9d55-2f3c9a1b6e01';

let database: OpenedDatabase;
let pages: PageStore;
let service: Conversations | undefined;
beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
});
afterEach(async () => {
  await service?.close();
  service = undefined;
  database.close();
});

/** A stand-in `query`: runs `turn` once per question, then ends the turn. */
function fakeClaude(turn: (options: Options) => Promise<string>) {
  const prompts: string[] = [];
  const query: RunQuery = ({ prompt, options }) => {
    async function* run(): AsyncGenerator<SDKMessage> {
      yield {
        type: 'system',
        subtype: 'init',
        apiKeySource: 'none',
        claude_code_version: '9.9.9',
      } as unknown as SDKMessage;
      for await (const message of prompt) {
        prompts.push(message.message.content as string);
        const text = await turn(options);
        yield {
          type: 'assistant',
          message: { role: 'assistant', content: [{ type: 'text', text }] },
        } as unknown as SDKMessage;
        yield {
          type: 'result',
          subtype: 'success',
          is_error: false,
          result: 'done',
        } as unknown as SDKMessage;
      }
    }
    return run();
  };
  return { query, prompts };
}

/** Appends to a page the way Claude Code would, through the reply's tools. */
async function appendTool(options: Options, id: string): Promise<void> {
  const server = (options.mcpServers!['ariadne'] as { instance: McpServer })
    .instance;
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
  await client.callTool({
    name: 'append_to_page',
    arguments: { id, markdown: 'The art is late.' },
  });
  await client.close();
}

function conversationsFor(query: RunQuery): Conversations {
  const tasks = new TaskStore(database.db);
  const artifacts = new ArtifactStore(database.db);
  const comments = new CommentStore(database.db);
  service = new Conversations({
    db: database.db,
    pages,
    tasks,
    artifacts,
    comments,
    memory: new Memory({ db: database.db, pages, tasks }),
    tools: (around) =>
      workspaceServer({ pages, tasks, artifacts, comments, around }),
    ai: new AiService({ db: database.db }),
    query,
    findClaudePath: () => Promise.resolve('/found/claude'),
    env: claudeEnv({ PATH: '/bin' }),
    tracker: new Runs({ quietMs: 0 }),
    now: () => new Date('2026-12-10T09:00:00.000Z'),
  });
  return service;
}

/** Runs `start` and resolves with the reply it stores, once idle. */
function answered(
  conversations: Conversations,
  start: () => void,
): Promise<{ id: number }> {
  return new Promise((resolve) => {
    let reply: { id: number } | undefined;
    const stop = conversations.onChange((change) => {
      if (change.kind === 'message' && change.message.role === 'assistant')
        reply = change.message;
      if (
        reply &&
        change.kind === 'conversation' &&
        change.conversation.status === 'idle'
      ) {
        stop();
        resolve(reply);
      }
    });
    start();
  });
}

const pageText = (id: string): string => {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, pages.load(id));
  return doc.getXmlFragment('content').toString();
};

describe('Retry after an answer that changed something', () => {
  it('tells the new answer what is done, and keeps the change undoable', async () => {
    const page = pages.create(null, 'Game design');
    let count = 0;
    const { query, prompts } = fakeClaude(async (options) => {
      if (++count === 1) await appendTool(options, page.id);
      return `Answer ${count}`;
    });
    const conversations = conversationsFor(query);
    const first = await answered(conversations, () =>
      conversations.send(ID, 'Add risks'),
    );
    await answered(conversations, () =>
      conversations.retry(first.id, {
        ai: { provider: 'claude', model: 'claude-opus-5-5' },
      }),
    );
    expect(prompts[1]).toContain('already made these changes');
    expect(prompts[1]).toContain('Game design');
    expect(pageText(page.id).match(/The art is late/g)).toHaveLength(1);

    // The hidden answer's change can still be undone after a relaunch.
    await service?.close();
    const later = fakeClaude(() => Promise.resolve('Again'));
    const relaunched = conversationsFor(later.query);
    const stored = relaunched.get(ID).messages.find((m) => m.id === first.id)!;
    expect(stored.hidden).toBe(true);
    await relaunched.undo(stored.changes[0]!.id);
    expect(pageText(page.id)).not.toContain('The art is late');

    // Once undone, a later Retry no longer lists it.
    await answered(relaunched, () => relaunched.retry(first.id));
    expect(later.prompts[0]).not.toContain('already made these changes');
  });
});
