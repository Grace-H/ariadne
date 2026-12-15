import type { HostEvent } from '@ariadne/contracts';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import { fromMarkdown } from './markdown/parse.ts';
import { toMarkdown } from './markdown/write.ts';
import { pageFeature } from './page-rpc.ts';
import type { PageStore } from './pages.ts';
import { openWorkspace } from './workspace.ts';

let database: OpenedDatabase;
let pages: PageStore;
let feature: ReturnType<typeof pageFeature>;
let events: HostEvent[];
let now: Date;
/** The same moment for the page store's clock and the reminder clock. */
function at(...parts: [number, number, number, number?, number?]) {
  now = new Date(...parts);
  vi.setSystemTime(now);
}
beforeEach(() => {
  database = openDatabase(':memory:');
  const workspace = openWorkspace(database.db, {});
  pages = workspace.pages;
  events = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  at(2026, 11, 10, 14);
  feature = pageFeature(
    {
      workspace,
      db: database.db,
      clients: { broadcast: (event) => events.push(event) },
    },
    { now: () => now, timers: false },
  );
});
afterEach(async () => {
  vi.useRealTimers();
  await feature.close?.();
  database.close();
});
function write(id: string, markdown: string) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, pages.load(id));
  const content = doc.getXmlFragment('content');
  content.delete(0, content.length);
  content.insert(0, fromMarkdown(markdown));
  pages.applyUpdate(id, Y.encodeStateAsUpdate(doc));
  const result = toMarkdown(doc);
  doc.destroy();
  return result;
}
const take = () =>
  feature.handlers['pages.takeReminders'](undefined, undefined as never);
const date = '[2026-12-10 14:01](ariadne:date/2026-12-10T14:01)';
it('indexes dates and delivers once after the time arrives, even across edits', async () => {
  const { id } = pages.create(null, 'Printer');
  expect(write(id, 'Call ' + date)).toBe('Call ' + date);
  expect(pages.search('2026-12-10').map((hit) => hit.id)).toEqual([id]);
  feature.reminders.check();
  expect(events.some((event) => event.event === 'pages.remindersDue')).toBe(
    false,
  );
  expect(await take()).toEqual([]);
  at(2026, 11, 10, 14, 1);
  feature.reminders.check();
  expect(events.some((event) => event.event === 'pages.remindersDue')).toBe(
    true,
  );
  expect(await take()).toEqual([
    { id, title: 'Printer', due: '2026-12-10T14:01' },
  ]);
  write(id, 'Changed ' + date);
  expect(await take()).toEqual([]);
});
it('cancels removed times and skips trash, templates and dates alone', async () => {
  const { id } = pages.create(null, 'Changed');
  write(id, date);
  write(id, '[2026-12-10](ariadne:date/2026-12-10)');
  expect(pages.search('2026-12-10').map((hit) => hit.id)).toEqual([id]);
  const trashed = pages.create(null, 'Trash');
  write(trashed.id, date);
  pages.delete(trashed.id);
  const template = pages.create(null, 'Template');
  write(template.id, date);
  pages.setTemplate(template.id, true);
  at(2026, 11, 10, 16);
  expect(await take()).toEqual([]);
});

it('replaces an old time and catches up once after a pause', async () => {
  const { id } = pages.create(null, 'Launch');
  write(id, date);
  write(id, date.replaceAll('14:01', '15:45'));
  at(2026, 11, 10, 15, 30);
  expect(await take()).toEqual([]);
  at(2026, 11, 10, 16);
  expect(await take()).toEqual([
    { id, title: 'Launch', due: '2026-12-10T15:45' },
  ]);
  expect(await take()).toEqual([]);
});

it('does not notify for a time that was already past when its chip arrived', async () => {
  const { id } = pages.create(null, 'Imported');
  // An agent's Markdown link, an import or a duplicate can carry any time.
  write(id, '[old](ariadne:date/2024-01-01T09:00) ' + date);
  expect(await take()).toEqual([]);
  at(2026, 11, 10, 14, 1);
  expect(await take()).toEqual([
    { id, title: 'Imported', due: '2026-12-10T14:01' },
  ]);
});

it('stays silent when a chip is removed and put back after its time passed', async () => {
  const { id } = pages.create(null, 'Undo');
  write(id, date);
  at(2026, 11, 10, 14, 1);
  expect(await take()).toHaveLength(1);
  write(id, 'gone');
  write(id, date);
  expect(await take()).toEqual([]);
});

it('hands out at most 100 due reminders at a time and the rest next', async () => {
  const { id } = pages.create(null, 'Many');
  const minutes = Array.from({ length: 101 }, (_, i) => {
    const time = '14:' + String(i % 60).padStart(2, '0');
    const day = i < 60 ? '2026-12-11' : '2026-12-12';
    return `[x](ariadne:date/${day}T${time})`;
  });
  write(id, minutes.join(' '));
  at(2026, 11, 13, 9);
  expect(await take()).toHaveLength(100);
  expect(await take()).toHaveLength(1);
  expect(await take()).toEqual([]);
});
