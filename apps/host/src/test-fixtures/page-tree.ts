import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';

let database: OpenedDatabase;
export let pages: PageStore;
export let projects: ProjectStore;
let client: Client;

/**
 * Opens a fresh workspace and MCP client before each test of the file that
 * calls it, and closes them after. Tests share workers (`isolate: false`),
 * so this module loads once per worker: hooks at its top level would run
 * only for the first file that imports it.
 */
export function usePageTree(): void {
  beforeEach(async () => {
    database = openDatabase(':memory:');
    pages = new PageStore(database.db);
    const tasks = new TaskStore(database.db);
    projects = new ProjectStore(database.db, pages, tasks);
    const server = workspaceServer({ pages, tasks, projects });
    const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(clientSide);
  });
  afterEach(async () => {
    await client.close();
    database.close();
  });
}

/** Seed only the tree list_pages reads, without editing thousands of documents. */
export function seed(
  add: (page: (parent: string | null, title: string) => { id: string }) => void,
) {
  const sqlite = database.db.$client;
  const insert = sqlite.prepare(
    'INSERT INTO pages (id, parent_id, title, position) VALUES (?, ?, ?, ?)',
  );
  let position = 0;
  sqlite.transaction(() =>
    add((parent, title) => {
      const id = randomUUID();
      insert.run(id, parent, title, position++);
      return { id };
    }),
  )();
}

export async function listPages(args: Record<string, unknown> = {}) {
  const result = (await client.callTool({
    name: 'list_pages',
    arguments: args,
  })) as { content: { text: string }[]; isError?: boolean };
  return { text: result.content[0]?.text ?? '', isError: !!result.isError };
}
