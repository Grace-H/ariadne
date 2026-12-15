// @vitest-environment happy-dom
import { fromBase64, toBase64, type Editor } from '@ariadne/editor';
import { afterEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { latestAnswer } from './latest-answer.ts';
import { createPageSessions } from './page-sessions.ts';
import type { Shell } from './shell.ts';

function setup() {
  document.body.innerHTML =
    '<div id="page"><textarea id="page-title"></textarea><div id="editor"></div><span id="save-state"></span></div>';
  const field = document.querySelector('textarea')!;
  const stored = new Map<string, string>();
  const bodies = new Map<string, Y.Doc>();
  const copyText = vi.fn(() => Promise.resolve());
  const call = vi.fn(
    (
      method: string,
      { id, title, update }: { id: string; title: string; update: string },
    ) => {
      const doc = bodies.get(id) ?? new Y.Doc();
      bodies.set(id, doc);
      if (method === 'pages.rename') {
        if (title.length > 500)
          return Promise.reject(
            new Error('invalid_params: Invalid params for pages.rename'),
          );
        stored.set(id, title);
      }
      if (method === 'pages.update') Y.applyUpdate(doc, fromBase64(update));
      return Promise.resolve({ state: toBase64(Y.encodeStateAsUpdate(doc)) });
    },
  );
  const showNotice = vi.fn<Shell['showNotice']>();
  const shell = {
    api: { call, copyText, watchPages: vi.fn() },
    showNotice,
    run: vi.fn(),
    refresh: vi.fn(() => Promise.resolve()),
    pages: [
      { id: 'a', title: 'First' },
      { id: 'b', title: 'Second' },
    ],
    unsaved: new Set(),
    pendingRenames: new Map(),
    opening: 0,
    opens: latestAnswer(),
    renames: latestAnswer(),
    renderTree: vi.fn(),
    renderDaily: vi.fn(),
    loadBacklinks: vi.fn(),
  } as unknown as Shell;
  const sessions = createPageSessions(shell, {
    mountEditor: () =>
      ({ destroy: vi.fn(), setOptions: vi.fn() }) as unknown as Editor,
    onOpened: vi.fn(),
    beforeClose: vi.fn(),
    afterClose: vi.fn(),
    catchUp: vi.fn(),
    onTitleTyped: vi.fn(),
    onTitleStored: vi.fn(),
  });
  return { field, stored, shell, showNotice, copyText, call, ...sessions };
}

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
  vi.useRealTimers();
});

it('limits a long paste, then saves and reopens another page', async () => {
  const t = setup();
  await t.openPage('a');
  expect(t.field.maxLength).toBe(500);
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', 'a'.repeat(501));
  t.field.dispatchEvent(new ClipboardEvent('paste', { clipboardData }));
  // Simulate Chromium inserting only the text that fits.
  t.field.value = clipboardData
    .getData('text/plain')
    .slice(0, t.field.maxLength);
  t.field.dispatchEvent(new Event('input'));
  expect(t.showNotice.mock.calls[0]?.[0]).toContain('500');
  await t.openPage('b');
  t.shell.current!.doc.getText().insert(0, 'Other edits');
  expect(await t.saveNow()).toBe(true);
  await t.openPage('a');
  expect(t.field.value).toBe('a'.repeat(500));
  expect(t.stored.get('a')).toBe(t.field.value);
  await t.openPage('b');
  expect(t.shell.current!.doc.getText().toString()).toBe('Other edits');
  await t.closePage();
});

it('repairs an invalid queued title by name and offers the complete original', async () => {
  const t = setup();
  const original = 'Recipes ' + 'a'.repeat(491) + '🍐';
  t.shell.pendingRenames.set('a', original);
  t.shell.pendingRenames.set('b', 'New title');
  expect(await t.saveNow()).toBe(true);
  expect(t.stored.get('a')).toBe(original.slice(0, 499));
  expect(t.stored.get('b')).toBe('New title');
  expect(t.showNotice.mock.calls[0]?.[0]).toContain('Recipes');
  t.showNotice.mock.calls[0]?.[1]?.run();
  expect(t.copyText).toHaveBeenCalledWith(original);
  expect(await t.saveNow()).toBe(true);
  expect(t.call).toHaveBeenCalledTimes(2);
});

it('still retries a transient rename failure', async () => {
  vi.useFakeTimers();
  const t = setup();
  t.shell.pendingRenames.set('a', 'Keep me');
  t.call.mockRejectedValueOnce(new Error('offline'));
  expect(await t.saveNow()).toBe(false);
  expect(await t.saveNow()).toBe(true);
  expect(t.stored.get('a')).toBe('Keep me');
});

it('reports a host validation refusal once without blocking another rename', async () => {
  const t = setup();
  t.shell.pendingRenames.set('a', 'Recipes');
  t.shell.pendingRenames.set('b', 'Saved');
  t.call.mockRejectedValueOnce(
    new Error(
      "Error invoking remote method 'call': Error: invalid_params: Invalid params for pages.rename",
    ),
  );
  expect(await t.saveNow()).toBe(true);
  expect(t.showNotice.mock.calls[0]?.[0]).toContain('Recipes');
  t.showNotice.mock.calls[0]?.[1]?.run();
  expect(t.copyText).toHaveBeenCalledWith('Recipes');
  expect(t.stored.get('b')).toBe('Saved');
  expect(await t.saveNow()).toBe(true);
  expect(t.call).toHaveBeenCalledTimes(2);
});

it('keeps a newer title typed while a refused one was on its way', async () => {
  const t = setup();
  t.shell.pendingRenames.set('a', 'Recipes');
  t.call.mockImplementationOnce(async () => {
    t.shell.pendingRenames.set('a', 'Newer');
    throw new Error('invalid_params: Invalid params for pages.rename');
  });
  await t.saveNow();
  // The newer title is sent by the next round and stored; no refusal notice.
  expect(t.stored.get('a')).toBe('Newer');
  expect(t.showNotice).not.toHaveBeenCalled();
});

it('keeps watching the last page opened when earlier opens finish late', async () => {
  const t = setup();
  t.shell.pages.push({ id: 'c', title: 'Third' } as never);
  await t.openPage('a');
  t.shell.current!.doc.getText().insert(0, 'Dirty');
  // Hold the save of the old page, and C's load, separately.
  let releaseSave = () => {};
  let releaseLoad = () => {};
  const base = t.call.getMockImplementation()!;
  t.call.mockImplementation(
    (method: string, params: { id: string; title: string; update: string }) => {
      if (method === 'pages.update') {
        return new Promise((resolve) => {
          releaseSave = () => resolve(base(method, params));
        });
      }
      if (method === 'pages.load' && params.id === 'c') {
        const state = base(method, params);
        return new Promise((resolve) => {
          releaseLoad = () => resolve(state);
        });
      }
      return base(method, params);
    },
  );
  const openB = t.openPage('b');
  const openC = t.openPage('c');
  await vi.waitFor(() =>
    expect(t.call).toHaveBeenCalledWith('pages.load', { id: 'c' }),
  );
  releaseSave();
  await new Promise((r) => setTimeout(r, 0));
  // A change to C arrives while C is loading.
  const remote = new Y.Doc();
  remote.getText().insert(0, 'Remote');
  t.applyUpdate({
    id: 'c',
    update: toBase64(Y.encodeStateAsUpdate(remote)),
  });
  releaseLoad();
  await Promise.all([openB, openC]);
  expect(t.shell.current?.id).toBe('c');
  expect(t.shell.current!.doc.getText().toString()).toBe('Remote');
  const watched = vi.mocked(t.shell.api.watchPages).mock.calls.at(-1)![0];
  expect(watched).toContain('c');
  expect(watched).not.toContain('b');
  await t.closePage();
});
