import {
  MAX_NOTES_PER_RUN,
  PAGE_CONTENT_FIELD,
  type AgentRun,
  type HostEvent,
} from '@ariadne/contracts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { agentRuns } from '../db/schema.ts';
import { agentNotes } from '../db/project-context-schema.ts';
import { fromMarkdown } from '../markdown/parse.ts';
import { workspaceServer } from '../mcp.ts';
import { editPage, formatText, replaceText } from '../page-edit.ts';
import { storedMarkdown } from '../stored-markdown.ts';
import { openWorkspace, type Workspace } from '../workspace.ts';
import { agentNoteFeature } from './agent-notes-rpc.ts';
import { PROJECT_MEMORY_INTRO } from './memory.ts';

const RUN = '00000000-0000-4000-8000-00000000000a';
const LOOSE_RUN = '00000000-0000-4000-8000-00000000000b';
const TODAY = '2026-12-12';

let database: OpenedDatabase;
let workspace: Workspace;
let gameId: string;
let events: HostEvent[];
let remembered: { runId: string; noteId: string; text: string }[];
let feature: ReturnType<typeof agentNoteFeature>;
let clock: Date;

function addRun(id: string, projectId: string | null, title: string): void {
  database.db
    .insert(agentRuns)
    .values({
      id,
      projectId,
      folder: '/game',
      title,
      permissionMode: 'ask',
      status: 'running',
      createdAt: `${TODAY}T08:00:00.000Z`,
      updatedAt: `${TODAY}T08:00:00.000Z`,
    })
    .run();
}

beforeEach(() => {
  database = openDatabase(':memory:');
  workspace = openWorkspace(database.db, {});
  gameId = workspace.projects.create('Game', '', []).id;
  addRun(RUN, gameId, 'Fix the jump');
  addRun(LOOSE_RUN, null, 'Look around');
  events = [];
  remembered = [];
  clock = new Date(`${TODAY}T09:00:00.000Z`);
  feature = agentNoteFeature(
    {
      db: database.db,
      workspace,
      clients: { broadcast: (event) => events.push(event) },
    },
    {
      get: (id) => {
        const row = database.db.select().from(agentRuns).all();
        const run = row.find((each) => each.id === id)!;
        return { id, projectId: run.projectId, title: run.title } as AgentRun;
      },
      remembered: (runId, note) =>
        remembered.push({ runId, noteId: note.id, text: note.text }),
    },
    { now: () => clock },
  );
});
afterEach(() => database.close());

/** An MCP client of the workspace, as run `runId` (or the user's agent). */
async function agent(runId: string | null) {
  const server = workspaceServer({
    pages: workspace.pages,
    tasks: workspace.tasks,
    projects: workspace.projects,
    memory: feature.agentTools.memory,
    actor: { kind: 'agent', name: 'Claude Code', runId },
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await server.connect(serverSide);
  await client.connect(clientSide);
  return {
    async call(args: Record<string, unknown>) {
      const result = (await client.callTool({
        name: 'remember',
        arguments: args,
      })) as { content: { text: string }[]; isError?: boolean };
      return { text: result.content[0]?.text ?? '', isError: !!result.isError };
    },
    close: () => client.close(),
  };
}

/** The first paragraph of the note's list item, and its first or last text. */
function noteParagraph(doc: Y.Doc): Y.XmlElement {
  const list = doc
    .getXmlFragment(PAGE_CONTENT_FIELD)
    .toArray()[2] as Y.XmlElement;
  return (list.get(0) as Y.XmlElement).get(0) as Y.XmlElement;
}

function addToLine(doc: Y.Doc, where: 'start' | 'end', text: string): void {
  const parts = noteParagraph(doc).toArray();
  const run = (where === 'start' ? parts[0] : parts.at(-1)) as Y.XmlText;
  run.insert(where === 'start' ? 0 : run.length, text);
}

function nestBullet(doc: Y.Doc): void {
  const nested = new Y.XmlElement('bulletList');
  const item = new Y.XmlElement('listItem');
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText('Sam knows more')]);
  item.insert(0, [paragraph]);
  nested.insert(0, [item]);
  (noteParagraph(doc).parent as Y.XmlElement).insert(1, [nested]);
}

const memoryPage = () => workspace.projectMemory.page(gameId)!;
const markdown = () =>
  storedMarkdown(workspace.pages.load(memoryPage().id), workspace).trim();
const handlers = () => feature.handlers;
const newNotes = () => workspace.projectMemory.read(gameId).newNotes;

describe('agents remember what they learn', () => {
  it('saves a run’s note under From agents, with the date and a link to the run, and shows it in the run', async () => {
    const run = await agent(RUN);
    const answer = await run.call({
      fact: '  Tests need\nxvfb-run on Linux. ',
    });
    expect(answer).toEqual({
      text: "Remembered “Tests need xvfb-run on Linux.” under From agents on the project's Memory page. Later chats and runs in the project will read it.",
      isError: false,
    });
    await run.call({ fact: 'The server runs on port 4000.' });
    expect(markdown()).toBe(
      [
        PROJECT_MEMORY_INTRO,
        '',
        '## From agents',
        '',
        `- Tests need xvfb-run on Linux. (${TODAY}, [Fix the jump](ariadne:run/${RUN}))`,
        `- The server runs on port 4000. (${TODAY}, [Fix the jump](ariadne:run/${RUN}))`,
      ].join('\n'),
    );
    expect(remembered.map((each) => [each.runId, each.text])).toEqual([
      [RUN, 'Tests need xvfb-run on Linux.'],
      [RUN, 'The server runs on port 4000.'],
    ]);
    const notes = await handlers()['projects.runNotes']({ runId: RUN }, never);
    expect(notes.map((note) => [note.id, note.state])).toEqual(
      remembered.map((each) => [each.noteId, 'kept']),
    );
    // Every window hears of each note and of the tile's count.
    expect(events.filter((e) => e.event === 'projects.note')).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({
      event: 'projects.memory',
      data: { projectId: gameId, newNotes: 2 },
    });
    await run.close();
  });

  it('adds to the list under the heading wherever the user put it, and counts notes until the page is seen', async () => {
    const page = workspace.projectMemory.open(gameId);
    editPage(workspace.pages, page.id, (doc) => {
      doc
        .getXmlFragment(PAGE_CONTENT_FIELD)
        .push(
          fromMarkdown('## From agents\n\n- Old note\n\n## Mine\n\nA fact'),
        );
    });
    const run = await agent(RUN);
    await run.call({ fact: 'Use pnpm.' });
    expect(markdown()).toContain(
      `## From agents\n\n- Old note\n- Use pnpm. (${TODAY}, [Fix the jump](ariadne:run/${RUN}))\n\n## Mine`,
    );
    expect(newNotes()).toBe(1);

    clock = new Date(`${TODAY}T10:00:00.000Z`);
    expect(
      await handlers()['projects.memorySeen']({ projectId: gameId }, never),
    ).toMatchObject({ newNotes: 0 });
    clock = new Date(`${TODAY}T11:00:00.000Z`);
    await run.call({ fact: 'Builds take 3 minutes.' });
    expect(newNotes()).toBe(1);
    await run.close();
  });

  it('undoes and edits a note’s line, and drops the heading once nothing is under it', async () => {
    const run = await agent(RUN);
    await run.call({ fact: 'Tests need xvfb-run.' });
    const [note] = await handlers()['projects.runNotes']({ runId: RUN }, never);

    const edited = await handlers()['projects.editNote'](
      { id: note!.id, text: 'Tests need xvfb-run on Linux only.' },
      never,
    );
    expect(edited).toMatchObject({
      text: 'Tests need xvfb-run on Linux only.',
      state: 'kept',
    });
    expect(markdown()).toContain(
      `- Tests need xvfb-run on Linux only. (${TODAY}, [Fix the jump](ariadne:run/${RUN}))`,
    );

    const removed = await handlers()['projects.removeNote'](
      { id: note!.id },
      never,
    );
    expect(removed.state).toBe('removed');
    expect(markdown()).toBe(PROJECT_MEMORY_INTRO);
    expect(newNotes()).toBe(0);
    // Once removed, it stays removed and can't be edited.
    expect(
      (await handlers()['projects.removeNote']({ id: note!.id }, never)).state,
    ).toBe('removed');
    expect(() =>
      handlers()['projects.editNote']({ id: note!.id, text: 'Back' }, never),
    ).toThrow('taken off');
    await run.close();
  });

  it('leaves a line the user changed alone, and says so', async () => {
    const run = await agent(RUN);
    await run.call({ fact: 'Tests need xvfb-run.' });
    const [note] = await handlers()['projects.runNotes']({ runId: RUN }, never);
    editPage(workspace.pages, memoryPage().id, (doc) =>
      replaceText(doc, 'Tests need', 'Our tests need'),
    );
    expect(() =>
      handlers()['projects.editNote']({ id: note!.id, text: 'New' }, never),
    ).toThrow('changed or deleted on the Memory page');
    // Undo leaves the user's line as it is, and stops counting the note.
    expect(
      (await handlers()['projects.removeNote']({ id: note!.id }, never)).state,
    ).toBe('removed');
    expect(markdown()).toContain('Our tests need xvfb-run.');
    expect(newNotes()).toBe(0);
    await run.close();
  });

  describe('Undo only removes a line left exactly as the agent wrote it', () => {
    /** Each user change to the one note's line, as the page would hold it. */
    const changes: [string, (doc: Y.Doc) => void][] = [
      [
        'text added after the link',
        (doc) => addToLine(doc, 'end', ' Ask Sam.'),
      ],
      ['text added before it', (doc) => addToLine(doc, 'start', 'Note: ')],
      [
        'formatting applied',
        (doc) => formatText(doc, 'xvfb-run', { bold: true }),
      ],
      ['a nested bullet added', (doc) => nestBullet(doc)],
    ];
    for (const [name, change] of changes)
      it(`keeps the line when the user made ${name}`, async () => {
        const run = await agent(RUN);
        await run.call({ fact: 'Tests need xvfb-run.' });
        const [note] = await handlers()['projects.runNotes'](
          { runId: RUN },
          never,
        );
        editPage(workspace.pages, memoryPage().id, change);
        const before = markdown();
        const removed = await handlers()['projects.removeNote'](
          { id: note!.id },
          never,
        );
        expect(removed).toMatchObject({ state: 'removed', leftOnPage: true });
        expect(markdown()).toBe(before);
        expect(newNotes()).toBe(0);
        // After a relaunch the run still says the line was left.
        expect(
          (await handlers()['projects.runNotes']({ runId: RUN }, never))[0],
        ).toMatchObject({ state: 'removed', leftOnPage: true });
        await run.close();
      });

    it('keeps every copy when the note appears twice', async () => {
      const run = await agent(RUN);
      await run.call({ fact: 'Tests need xvfb-run.' });
      const [note] = await handlers()['projects.runNotes'](
        { runId: RUN },
        never,
      );
      editPage(workspace.pages, memoryPage().id, (doc) => {
        const list = doc
          .getXmlFragment(PAGE_CONTENT_FIELD)
          .toArray()[2] as Y.XmlElement;
        list.insert(1, [(list.get(0) as Y.XmlElement).clone()]);
      });
      const before = markdown();
      expect(
        await handlers()['projects.removeNote']({ id: note!.id }, never),
      ).toMatchObject({ state: 'removed', leftOnPage: true });
      expect(markdown()).toBe(before);
      await run.close();
    });

    it('keeps both lines when one copy is untouched and one is edited', async () => {
      const run = await agent(RUN);
      await run.call({ fact: 'Tests need xvfb-run.' });
      const [note] = await handlers()['projects.runNotes'](
        { runId: RUN },
        never,
      );
      editPage(workspace.pages, memoryPage().id, (doc) => {
        const list = doc
          .getXmlFragment(PAGE_CONTENT_FIELD)
          .toArray()[2] as Y.XmlElement;
        list.insert(1, [(list.get(0) as Y.XmlElement).clone()]);
        const copy = (list.get(1) as Y.XmlElement).get(0) as Y.XmlElement;
        (copy.toArray().at(-1) as Y.XmlText).insert(1, ' Ask Sam.');
      });
      const before = markdown();
      expect(
        await handlers()['projects.removeNote']({ id: note!.id }, never),
      ).toMatchObject({ state: 'removed', leftOnPage: true });
      expect(markdown()).toBe(before);
      await run.close();
    });

    it('treats a note outside a run the same way', async () => {
      const mine = await agent(null);
      await mine.call({ fact: 'Art is in /assets.', project: 'Game' });
      await mine.call({ fact: 'Keep me.', project: 'Game' });
      const rows = database.db.select().from(agentNotes).all();
      editPage(workspace.pages, memoryPage().id, (doc) => {
        const list = doc
          .getXmlFragment(PAGE_CONTENT_FIELD)
          .toArray()[2] as Y.XmlElement;
        const para = (list.get(1) as Y.XmlElement).get(0) as Y.XmlElement;
        (para.get(0) as Y.XmlText).insert(0, 'Note: ');
      });
      const plain = rows.find((row) => row.text === 'Art is in /assets.')!;
      const edited = rows.find((row) => row.text === 'Keep me.')!;
      expect(
        await handlers()['projects.removeNote']({ id: edited.id }, never),
      ).toMatchObject({ state: 'removed', leftOnPage: true });
      expect(markdown()).toContain('Note: Keep me.');
      expect(
        (await handlers()['projects.removeNote']({ id: plain.id }, never))
          .leftOnPage,
      ).toBeUndefined();
      expect(markdown()).not.toContain('/assets');
      await mine.close();
    });

    it('removes an untouched line, with no notice', async () => {
      const run = await agent(RUN);
      await run.call({ fact: 'Tests need xvfb-run.' });
      await run.call({ fact: 'Port is 4000.' });
      const [first] = await handlers()['projects.runNotes'](
        { runId: RUN },
        never,
      );
      const removed = await handlers()['projects.removeNote'](
        { id: first!.id },
        never,
      );
      expect(removed.state).toBe('removed');
      expect(removed.leftOnPage).toBeUndefined();
      expect(markdown()).not.toContain('xvfb-run');
      expect(markdown()).toContain('Port is 4000.');
      await run.close();
    });
  });

  it('lets the user’s own agents name the project, and refuses what it can’t save', async () => {
    const mine = await agent(null);
    expect((await mine.call({ fact: 'A fact' })).isError).toBe(true);
    expect(
      await mine.call({ fact: 'The art is in /assets.', project: 'Game' }),
    ).toMatchObject({ isError: false });
    expect(markdown()).toContain(`- The art is in /assets. (${TODAY})`);
    expect((await mine.call({ fact: 'x', project: 'Nowhere' })).isError).toBe(
      true,
    );

    const loose = await agent(LOOSE_RUN);
    expect(await loose.call({ fact: 'A fact' })).toEqual({
      text: 'This run is in no project, so there is no project memory to add to.',
      isError: true,
    });
    await loose.close();

    // A day's worth from agents outside a run, and no repeats.
    expect(
      (await mine.call({ fact: 'The art is in /assets.', project: 'Game' }))
        .text,
    ).toContain('already on the project');
    for (let i = 1; i < MAX_NOTES_PER_RUN; i++)
      await mine.call({ fact: `Mine ${i}`, project: 'Game' });
    expect(
      (await mine.call({ fact: 'One too many', project: 'Game' })).text,
    ).toContain('the most for a day');
    await mine.close();

    const run = await agent(RUN);
    expect((await run.call({ fact: '   ' })).isError).toBe(true);
    // Control and direction characters from the model don't reach the page.
    await run.call({ fact: 'Tabs\u0007 and \u202Ereversed' });
    expect(markdown()).toContain('- Tabs and reversed (');
    for (let i = 1; i < MAX_NOTES_PER_RUN; i++)
      expect((await run.call({ fact: `Fact ${i}` })).isError).toBe(false);
    const past = await run.call({ fact: 'One more' });
    expect(past.isError).toBe(true);
    expect(past.text).toContain(`already saved ${MAX_NOTES_PER_RUN} notes`);

    workspace.projects.update(gameId, { archived: true });
    const archived = await agent(null);
    expect(
      (await archived.call({ fact: 'Late', project: gameId })).text,
    ).toContain('archived');
    await run.close();
    await archived.close();
  });

  it('reads a run link back from Markdown as the same chip', () => {
    const [list] = fromMarkdown(
      `- A fact ([Fix the jump](ariadne:run/${RUN}))`,
    );
    const doc = new Y.Doc();
    doc.getXmlFragment(PAGE_CONTENT_FIELD).push([list!]);
    expect(doc.getXmlFragment(PAGE_CONTENT_FIELD).toString()).toContain(
      `(<runlink runId="${RUN}" title="Fix the jump"></runlink>)`,
    );
  });
});

/** Handlers here ignore their connection. */
const never = undefined as never;
