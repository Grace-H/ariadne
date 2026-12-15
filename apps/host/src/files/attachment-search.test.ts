import { PAGE_CONTENT_FIELD, MATCH_START, MATCH_END } from '@ariadne/contracts';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { ConversationStore } from '../conversations/store.ts';
import { openDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import { searchPdfText } from './search-pdf.ts';
import { AttachmentSearch } from './attachment-search.ts';
import { fileBlock } from './markdown.ts';
import { FileStore } from './store.ts';
import { typicalMs } from '../../../../test-fixtures/timing.ts';
import { testPdf } from './test-pdf.ts';

it('finds existing and new PDF blocks under their live names and respects project scope and trash', async () => {
  const database = openDatabase(':memory:');
  const { db } = database;
  const pages = new PageStore(db);
  const tasks = new TaskStore(db);
  const project = new ProjectStore(db, pages, tasks).create('Work');
  const files = new FileStore(db);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const page = pages.create(null, 'Notes', undefined, project.id);
  const doc = new Y.Doc();
  const body = doc.getXmlFragment(PAGE_CONTENT_FIELD);
  const broken = files.store(Buffer.from('%PDF-1.7 broken'));
  const stored = files.store(testPdf(['Revenue grew']));
  body.insert(0, [
    fileBlock(broken, 'bad.pdf'),
    fileBlock(stored, 'Annual.pdf'),
  ]);
  const save = () => pages.applyUpdate(page.id, Y.encodeStateAsUpdate(doc));
  save();
  const index = new AttachmentSearch(db, files);
  const find = (query: string, projectId?: string) =>
    index.search({ query, projectId, limit: 5 });
  try {
    await vi.waitFor(
      () => {
        expect(find('revenue', project.id)).toEqual([
          {
            id: stored.id,
            name: 'Annual.pdf',
            snippet: MATCH_START + 'Revenue' + MATCH_END + ' grew',
          },
        ]);
        expect(warn).toHaveBeenCalledWith('[pdf-search]', expect.any(String));
      },
      { timeout: 5000 },
    );
    expect(find('revenue', 'other')).toEqual([]);
    expect(find('page')).toEqual([]);
    body.delete(0, 2);
    const other = files.store(testPdf(['Blueberries']));
    body.insert(0, [fileBlock(other, 'fruit.pdf')]);
    save();
    expect(find('revenue')).toEqual([]);
    await vi.waitFor(
      () => expect(find('blue')).toMatchObject([{ name: 'fruit.pdf' }]),
      { timeout: 5000 },
    );
    pages.delete(page.id);
    expect(find('blue')).toEqual([]);

    const task = tasks.add('Shopping');
    tasks.applyUpdate(task.id, Y.encodeStateAsUpdate(doc));
    await vi.waitFor(() =>
      expect(find('blue')).toMatchObject([{ name: 'fruit.pdf' }]),
    );
    expect(find('blue', project.id)).toEqual([]);

    const chats = new ConversationStore(db, () => new Date());
    const chat = chats.create('chat', 'Review', project.id);
    chats.append(chat.id, {
      role: 'user',
      text: 'Read this',
      reads: [],
      memory: [],
      changes: [],
      error: null,
      attachments: [
        {
          kind: 'file',
          type: 'pdf',
          id: stored.id,
          name: 'Budget.pdf',
          size: stored.size,
          leftOut: false,
        },
      ],
    });
    expect(find('revenue', project.id)).toMatchObject([{ name: 'Budget.pdf' }]);
    chats.delete(chat.id);
    expect(find('revenue')).toEqual([]);
  } finally {
    warn.mockRestore();
    doc.destroy();
    index.close();
    pages.flushHistory();
    database.close();
  }
}, 15000);

it('stops indexing a long PDF at the search character limit', async () => {
  const pages = Array.from({ length: 110 }, () => 'apple '.repeat(170));
  const result = await searchPdfText(
    testPdf(['Start', ...pages, 'EndMarker'], 1),
    new AbortController().signal,
  );
  expect(result?.length).toBeGreaterThan(90_000);
  expect(result).not.toContain('EndMarker');
  expect(result?.length).toBeLessThanOrEqual(100_000);
}, 10000);

it('keeps the PDF text across a restart and reads only files added since', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'pdf-index-'));
  const open = () => {
    const database = openDatabase(join(folder, 'workspace.sqlite'));
    return { database, files: new FileStore(database.db) };
  };
  try {
    let { database, files } = open();
    const first = files.store(testPdf(['Mangoes are ripe']));
    let index = new AttachmentSearch(database.db, files, folder);
    const find = (query: string) =>
      index.search({ query, projectId: undefined, limit: 5 });
    // A file with no page or chat holding it has no name, so no hit: look
    // at the stored text itself.
    const stored = () =>
      database.db.$client
        .prepare('SELECT id FROM pdf_words WHERE pdf_words MATCH ?')
        .all('mangoes');
    await vi.waitFor(() => expect(stored()).toHaveLength(1), {
      timeout: 5000,
    });
    index.close();
    database.close();

    // No text of a PDF in the system's temporary folder: it is in the data folder.
    expect(readdirSync(folder)).toContain('pdf-index.sqlite');

    ({ database, files } = open());
    const read = vi.spyOn(files, 'read');
    const second = files.store(testPdf(['Papayas too']));
    index = new AttachmentSearch(database.db, files, folder);
    await vi.waitFor(
      () =>
        expect(
          database.db.$client
            .prepare('SELECT id FROM pdf_words WHERE pdf_words MATCH ?')
            .all('papayas'),
        ).toHaveLength(1),
      { timeout: 5000 },
    );
    expect(stored()).toHaveLength(1);
    expect(read.mock.calls.map((call) => call[0])).toEqual([second.id]);
    expect(find('nothing')).toEqual([]);
    expect(first.id).not.toBe(second.id);
    index.close();
    database.close();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}, 20000);

it('answers from thousands of indexed PDFs quickly', () => {
  const database = openDatabase(':memory:');
  const { db } = database;
  const files = new FileStore(db);
  const pages = new PageStore(db);
  const page = pages.create(null, 'Library');
  const index = new AttachmentSearch(db, files);
  try {
    const raw = db.$client;
    const word = raw.prepare('INSERT INTO pdf_words VALUES(?,?)');
    const ref = raw.prepare("INSERT INTO pdf_refs VALUES('page',?,?,?)");
    raw.transaction(() => {
      for (let n = 0; n < 3000; n += 1) {
        const id = `file-${n}`;
        word.run(id, `Chapter ${n} ${'lorem ipsum dolor '.repeat(300)}`);
        ref.run(page.id, id, `Book ${n}.pdf`);
      }
    })();
    const search = () =>
      index.search({ query: 'chapter 2999', projectId: undefined, limit: 8 });
    expect(search()).toMatchObject([{ name: 'Book 2999.pdf' }]);
    expect(typicalMs(search)).toBeLessThan(250);
  } finally {
    index.close();
    pages.flushHistory();
    database.close();
  }
}, 20000);
