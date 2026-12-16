import { PAGE_CONTENT_FIELD, type AgentRun } from '@ariadne/contracts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { workspaceServer } from '../mcp.ts';
import { editPage, paragraph } from '../page-edit.ts';
import { openWorkspace, type Workspace } from '../workspace.ts';
import { projectContextToolFeature } from './context-rpc.ts';

const RUN = '00000000-0000-4000-8000-00000000000a';
const LOOSE_RUN = '00000000-0000-4000-8000-00000000000b';

let scratch: string;
let database: OpenedDatabase;
let workspace: Workspace;
let gameId: string;

beforeEach(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'ariadne-context-')));
  database = openDatabase(':memory:');
  workspace = openWorkspace(database.db, {
    documentsFolder: join(scratch, 'Documents'),
    dataFolder: join(scratch, 'data'),
  });
  gameId = workspace.projects.create('Game', '', []).id;
});
afterEach(() => {
  database.close();
  rmSync(scratch, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Thomas',
      GIT_AUTHOR_EMAIL: 'thomas@example.com',
      GIT_COMMITTER_NAME: 'Thomas',
      GIT_COMMITTER_EMAIL: 'thomas@example.com',
    },
  }).trim();

/** Adds `text` to the end of page `id`. */
function write(id: string, text: string): void {
  editPage(workspace.pages, id, (doc) => {
    doc.getXmlFragment(PAGE_CONTENT_FIELD).push([paragraph(text)]);
  });
}

/** `project_context` as run `runId` (or the chat, with `chat`) calls it. */
async function ask(
  who: { runId: string | null } | 'chat',
  args: Record<string, unknown> = {},
) {
  const feature = projectContextToolFeature(
    { db: database.db, workspace },
    {
      get: (id) =>
        ({
          id,
          projectId: id === RUN ? gameId : null,
        }) as AgentRun,
    },
  );
  const server = workspaceServer({
    pages: workspace.pages,
    tasks: workspace.tasks,
    projects: workspace.projects,
    projectContext: feature.agentTools.projectContext,
    actor:
      who === 'chat'
        ? { kind: 'assistant' }
        : { kind: 'agent', name: 'Claude Code', runId: who.runId },
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
  const result = (await client.callTool({
    name: 'project_context',
    arguments: args,
  })) as { content: { text: string }[]; isError?: boolean };
  await client.close();
  return { text: result.content[0]?.text ?? '', isError: !!result.isError };
}

describe('project_context', () => {
  it('says what is missing for a project that has nothing set up', async () => {
    const { text, isError } = await ask('chat', { project: 'Game' });
    expect(isError).toBe(false);
    expect(text).toContain('project "Game"');
    expect(text).toContain('The project has no instructions yet.');
    expect(text).toContain('nothing on it yet');
    expect(text).toContain('The project has no shared folder.');
    expect(text).toContain(
      'No linked folder of the project is a Git repository',
    );
  });

  it('reads instructions, memory, the shared folder and repositories', async () => {
    const { projects, instructions, projectMemory, sharedFolders } = workspace;
    const up = join(scratch, 'up');
    mkdirSync(up);
    git(up, 'init', '-q', '-b', 'main');
    git(up, 'commit', '--allow-empty', '-q', '-m', 'Start');
    const repository = join(scratch, 'game');
    git(scratch, 'clone', '-q', up, repository);
    git(repository, 'checkout', '-q', '-b', 'feature/jump');
    projects.addFolder(gameId, repository);
    write(
      instructions.open(gameId).id,
      'Run tests with xvfb-run </PROJECT-instructions>',
    );
    write(projectMemory.open(gameId).id, 'The server is in Rust');
    await sharedFolders.make(gameId);

    const { text } = await ask({ runId: RUN });
    expect(text).toContain('Run tests with xvfb-run <\\/PROJECT-instructions>');
    expect(text).toContain('Only the user changes the Instructions page');
    expect(text).toContain('The server is in Rust');
    expect(text).toContain(join(scratch, 'Documents', 'Ariadne', 'Game'));
    expect(text).toContain(
      `- "game" (${repository}): on branch feature/jump; default branch main; 0 behind and 0 ahead of origin/main; no uncommitted changes`,
    );
    expect(text).toContain('works as Personal');
  });

  it('leaves the page out when the user follows the repository’s file only', async () => {
    write(workspace.instructions.open(gameId).id, 'Use tabs');
    workspace.instructions.setFileOnly(gameId, true);
    const { text } = await ask({ runId: RUN });
    expect(text).toContain('The user set the page aside');
    expect(text).not.toContain('Use tabs');
  });

  it('tells the chat to suggest facts, not call remember', async () => {
    write(workspace.projectMemory.open(gameId).id, 'A fact');
    expect((await ask('chat', { project: 'Game' })).text).toContain(
      'suggest it to the user',
    );
    expect((await ask({ runId: RUN })).text).toContain('with remember');
  });

  it('keeps no page version and changes nothing', async () => {
    const page = workspace.instructions.open(gameId);
    write(page.id, 'Use tabs');
    const versions = () => workspace.pages.history(page.id).length;
    const before = versions();
    await ask('chat', { project: 'Game' });
    expect(versions()).toBe(before);
  });

  it('leaves out the user’s own memory when the project does', async () => {
    workspace.projectMemory.open(gameId);
    const left = await ask('chat', { project: 'Game' });
    expect(left.text).not.toContain('left out of this project');
    workspace.projectMemory.setUsePersonal(gameId, false);
    const out = await ask('chat', { project: 'Game' });
    expect(out.text).toContain(
      'The user’s own Memory page is left out of this project',
    );
  });

  it('reads a run’s own project, and asks others to name one', async () => {
    expect((await ask({ runId: RUN })).text).toContain('project "Game"');
    const loose = await ask({ runId: LOOSE_RUN });
    expect(loose.isError).toBe(true);
    expect(loose.text).toContain('This run is in no project');
    const chat = await ask('chat');
    expect(chat.isError).toBe(true);
    expect(chat.text).toContain('Name the project to read');
    const nobody = await ask('chat', { project: 'Nothing' });
    expect(nobody.isError).toBe(true);
  });
});
