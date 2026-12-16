import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  changeParts,
  DEFAULT_SIDEBAR_PARTS,
  sidebarParts,
  type SidebarFacts,
  type SidebarPart,
} from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ConfirmAnswer } from './confirmations/confirmations.ts';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import { startMcp, type RunningMcp } from './mcp.ts';
import { PageStore } from './pages.ts';
import { ProjectStore } from './projects.ts';
import { TaskStore } from './tasks/store.ts';

const TOKEN = 'b'.repeat(43);
const NO_FACTS: SidebarFacts = { pages: new Map(), savedViews: new Map() };
const parts = (...types: string[]): SidebarPart[] =>
  types.map((type) => ({ id: type, type, hidden: false }) as SidebarPart);

describe('changeParts', () => {
  it('adds a built-in part once, hides, shows and moves it', () => {
    const start = parts('favourites', 'pages');
    const added = changeParts(
      start,
      { action: 'add', type: 'agents', index: 0 },
      NO_FACTS,
    );
    expect(added).toMatchObject({
      parts: [{ id: 'agents' }, { id: 'favourites' }, { id: 'pages' }],
    });
    expect(
      changeParts(start, { action: 'add', type: 'pages' }, NO_FACTS),
    ).toHaveProperty('error');
    const hidden = changeParts(
      start,
      { action: 'hide', part: 'Favourites' },
      NO_FACTS,
    );
    expect('parts' in hidden && hidden.parts[0]?.hidden).toBe(true);
    expect(
      changeParts(
        'parts' in hidden ? hidden.parts : [],
        { action: 'hide', part: 'favourites' },
        NO_FACTS,
      ),
    ).toHaveProperty('error');
    const moved = changeParts(
      start,
      { action: 'move', part: 'pages', index: 0 },
      NO_FACTS,
    );
    expect('parts' in moved && moved.parts.map((p) => p.id)).toEqual([
      'pages',
      'favourites',
    ]);
    expect(
      changeParts(start, { action: 'remove', part: 'ghost' }, NO_FACTS),
    ).toHaveProperty('error');
  });

  it('adds a link only with a web address and a title', () => {
    expect(
      changeParts(
        [],
        { action: 'add', type: 'link', url: 'javascript:alert(1)', title: 'x' },
        NO_FACTS,
      ),
    ).toHaveProperty('error');
    const link = changeParts(
      [],
      {
        action: 'add',
        type: 'link',
        url: 'https://example.org/a',
        title: ' Docs ',
      },
      NO_FACTS,
    );
    expect(link).toMatchObject({ parts: [{ type: 'link', title: 'Docs' }] });
  });

  it('adds a search named after what it looks for, and edits it', () => {
    const added = changeParts(
      [],
      { action: 'add', type: 'search', searchKind: 'page', since: 'week' },
      NO_FACTS,
    );
    expect(added).toMatchObject({
      parts: [
        {
          id: 'search',
          type: 'search',
          title: 'Pages changed this week',
          kind: 'page',
          words: '',
          since: 'week',
        },
      ],
    });
    if ('error' in added) throw new Error(added.error);
    // Changing only the title keeps what it looks for; new words rename it.
    const renamed = changeParts(
      added.parts,
      { action: 'edit', part: 'search', title: 'This week' },
      NO_FACTS,
    );
    expect(renamed).toMatchObject({
      parts: [{ title: 'This week', since: 'week' }],
    });
    const wider = changeParts(
      added.parts,
      { action: 'edit', part: 'search', words: 'plan', searchKind: 'task' },
      NO_FACTS,
    );
    expect(wider).toMatchObject({
      parts: [{ title: 'Tasks about “plan” changed this week', kind: 'task' }],
    });
    expect(
      changeParts(
        [{ id: 'pages', type: 'pages', hidden: false }],
        { action: 'edit', part: 'pages', words: 'x' },
        NO_FACTS,
      ),
    ).toHaveProperty('error');
    expect(
      changeParts(
        [],
        { action: 'add', type: 'search', words: 'x'.repeat(201) },
        NO_FACTS,
      ),
    ).toHaveProperty('error');
  });

  it('refuses a page that is not in the project', () => {
    expect(
      changeParts(
        [],
        { action: 'add', type: 'page', page: crypto.randomUUID() },
        NO_FACTS,
      ),
    ).toHaveProperty('error');
  });
});

describe('sidebar tools', () => {
  let database: OpenedDatabase;
  let pages: PageStore;
  let projects: ProjectStore;
  let mcp: RunningMcp;
  let client: Client;
  let answer: ConfirmAnswer;
  let asked: string[];

  beforeEach(async () => {
    database = openDatabase(':memory:');
    pages = new PageStore(database.db);
    const tasks = new TaskStore(database.db);
    projects = new ProjectStore(database.db, pages, tasks);
    answer = 'allowed';
    asked = [];
    mcp = await startMcp({
      pages,
      tasks,
      projects,
      ask: (request) => {
        asked.push(request.detail);
        return Promise.resolve(answer);
      },
      token: TOKEN,
      port: 0,
    });
    client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(mcp.url), {
        requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
      }),
    );
  });
  afterEach(async () => {
    await client.close();
    await mcp.close();
    database.close();
  });

  async function call(name: string, args: Record<string, unknown>) {
    const result = (await client.callTool({ name, arguments: args })) as {
      content: { text: string }[];
      isError?: boolean;
    };
    return { text: result.content[0]?.text ?? '', isError: !!result.isError };
  }

  it('reads the parts, and changes them only after the user says yes', async () => {
    const project = projects.create('Hollow');
    expect(
      (await call('read_project_sidebar', { project: 'Hollow' })).text,
    ).toContain('0. favourites (favourites)');

    answer = 'declined';
    const refused = await call('change_project_sidebar', {
      project: 'Hollow',
      action: 'add',
      type: 'agents',
    });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('Nothing changed');
    expect(sidebarParts(projects.get(project.id))).toEqual(
      DEFAULT_SIDEBAR_PARTS,
    );

    answer = 'allowed';
    const done = await call('change_project_sidebar', {
      project: 'Hollow',
      action: 'add',
      type: 'agents',
      index: 0,
    });
    expect(done.isError).toBe(false);
    expect(asked[1]).toContain('Add Agents to the sidebar');
    expect(sidebarParts(projects.get(project.id)).map((p) => p.id)).toEqual([
      'agents',
      'favourites',
      'pages',
    ]);

    await call('change_project_sidebar', {
      project: 'Hollow',
      action: 'hide',
      part: 'agents',
    });
    expect(sidebarParts(projects.get(project.id))[0]?.hidden).toBe(true);
    await call('change_project_sidebar', {
      project: 'Hollow',
      action: 'use_kind',
      kind: 'writing',
    });
    expect(sidebarParts(projects.get(project.id)).map((p) => p.id)).toEqual([
      'pages',
      'favourites',
    ]);
  });

  it('puts a page of the project in the sidebar and refuses one of another', async () => {
    const project = projects.create('Board');
    const other = projects.create('Other');
    const rules = pages.create(null, 'Rulebook', undefined, project.id);
    const foreign = pages.create(null, 'Elsewhere', undefined, other.id);
    expect(
      (
        await call('change_project_sidebar', {
          project: 'Board',
          action: 'add',
          type: 'page',
          page: foreign.id,
        })
      ).isError,
    ).toBe(true);
    const added = await call('change_project_sidebar', {
      project: 'Board',
      action: 'add',
      type: 'page',
      page: rules.id,
    });
    expect(added.isError).toBe(false);
    expect(sidebarParts(projects.get(project.id)).at(-1)).toMatchObject({
      type: 'page',
      pageId: rules.id,
    });
  });

  it('adds a search through the tool, reads it back and edits it', async () => {
    const project = projects.create('Notes');
    answer = 'allowed';
    const added = await call('change_project_sidebar', {
      project: 'Notes',
      action: 'add',
      type: 'search',
      search_kind: 'page',
      words: 'plan',
      since: 'week',
    });
    expect(added.isError).toBe(false);
    expect(
      (await call('read_project_sidebar', { project: 'Notes' })).text,
    ).toContain('search (search “Pages about “plan” changed this week”');
    const edited = await call('change_project_sidebar', {
      project: 'Notes',
      action: 'edit',
      part: 'search',
      since: 'today',
    });
    expect(edited.isError).toBe(false);
    expect(sidebarParts(projects.get(project.id)).at(-1)).toMatchObject({
      type: 'search',
      words: 'plan',
      since: 'today',
    });
  });

  it('creates a project from a kind', async () => {
    await call('create_project', { name: 'Hollow', kind: 'software' });
    const made = projects.list().find((p) => p.name === 'Hollow');
    expect(made && sidebarParts(made).map((p) => p.type)).toEqual([
      'agents',
      'code',
      'favourites',
      'pages',
    ]);
  });
});
