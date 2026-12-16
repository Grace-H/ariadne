import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommentStore } from './comments.ts';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import { workspaceServer } from './mcp.ts';
import { PageStore } from './pages.ts';
import { ProjectStore } from './projects.ts';
import { TaskStore } from './tasks/store.ts';

let database: OpenedDatabase;
let pages: PageStore;
let client: Client;

beforeEach(async () => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  const tasks = new TaskStore(database.db);
  const projects = new ProjectStore(database.db, pages, tasks);
  const server = workspaceServer({
    pages,
    tasks,
    projects,
    comments: new CommentStore(database.db),
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientSide);
});
afterEach(async () => {
  await client.close();
  database.close();
});

async function call(name: string, args: Record<string, unknown> = {}) {
  const result = (await client.callTool({ name, arguments: args })) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { text: result.content[0]?.text ?? '', isError: !!result.isError };
}

describe('archiving pages through MCP', () => {
  it('archives a page with its subpages, lists it, and puts it back', async () => {
    const plans = pages.create(null, 'Plans');
    pages.create(plans.id, 'Trip');
    expect((await call('archive_page', { id: plans.id })).text).toBe(
      'Archived “Plans” and one page inside it.',
    );
    expect((await call('archive_page', { id: plans.id })).text).toBe(
      '“Plans” is already archived.',
    );
    expect((await call('list_archived_pages')).text).toMatch(
      new RegExp(`^- Plans \\(id: ${plans.id}, archived: .+, subpages: 1\\)$`),
    );
    // Still in the tree listing, marked.
    expect((await call('list_pages')).text).toContain(
      `- Plans (id: ${plans.id}, archived)`,
    );
    expect((await call('unarchive_page', { id: plans.id })).text).toContain(
      'Pages put back: 2.',
    );
    expect((await call('list_archived_pages')).text).toBe(
      'No pages are archived.',
    );
    expect((await call('unarchive_page', { id: plans.id })).text).toBe(
      'That page is not archived.',
    );
  });

  it('refuses a page in the trash', async () => {
    const gone = pages.create(null, 'Gone');
    pages.delete(gone.id);
    expect((await call('archive_page', { id: gone.id })).isError).toBe(true);
  });
});

describe('peek_page', () => {
  it('tells a page’s start and counts without reading it all', async () => {
    const notes = pages.create(null, 'Notes');
    pages.create(notes.id, 'Inside');
    const answer = (await call('peek_page', { id: notes.id })).text;
    expect(answer).toContain(`“Notes” (id: ${notes.id})`);
    expect(answer).toContain('(no text yet)');
    expect(answer).toContain('0 words');
    expect(answer).toContain('1 subpages · 0 backlinks · 0 open comments');
  });
});
