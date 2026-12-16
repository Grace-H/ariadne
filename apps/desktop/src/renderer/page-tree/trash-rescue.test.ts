// @vitest-environment happy-dom
import type { Page } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session, Shell } from '../shell.ts';
import { applyTitleDrafts, rescueRemoved } from './trash-rescue.ts';
import { dropTitleDraft, keepTitleDraft, titleDrafts } from './title-drafts.ts';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';

const page = (id: string, title: string): Page => ({
  id,
  parentId: null,
  title,
  icon: '',
  position: 0,
  isTemplate: false,
  isDatabase: false,
  archivedAt: null,
  projectId: null,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
});

function session(id: string, flush: () => Promise<void>): Session {
  return { id, batcher: { flush }, doc: {} } as unknown as Session;
}

function fakeShell(pages: Page[]) {
  const calls: { method: string; params: unknown }[] = [];
  const shell = {
    pages,
    pendingRenames: new Map<string, string>(),
    unsaved: new Set<Session>(),
    current: undefined as Session | undefined,
    renames: { drop: vi.fn() },
    api: {
      call: vi.fn((method: string, params: unknown) => {
        calls.push({ method, params });
        return Promise.resolve();
      }),
    },
    closePage: vi.fn<(keep?: boolean) => Promise<void>>(() => {
      shell.current = undefined;
      return Promise.resolve();
    }),
    dropSession: vi.fn((s: Session) => shell.unsaved.delete(s)),
  };
  return { shell, calls, typed: shell as unknown as Shell };
}

afterEach(() => localStorage.clear());

describe('a page another window trashed (#1386)', () => {
  it('sends the open text before the page closes, and keeps the typed title', async () => {
    const { shell, typed } = fakeShell([]);
    const order: string[] = [];
    shell.current = session(A, () => {
      order.push('flush');
      return Promise.resolve();
    });
    shell.closePage.mockImplementation(() => {
      order.push('close');
      shell.current = undefined;
      return Promise.resolve();
    });
    shell.pendingRenames.set(A, 'New title');

    await rescueRemoved(typed);

    expect(order).toEqual(['flush', 'close']);
    expect(shell.closePage).toHaveBeenCalledWith(false);
    expect(shell.pendingRenames.size).toBe(0);
    expect(titleDrafts().map((d) => [d.id, d.title])).toEqual([
      [A, 'New title'],
    ]);
  });

  it('sends the text of a page closed earlier, and drops it once sent', async () => {
    const { shell, typed } = fakeShell([page(B, 'Kept')]);
    const flush = vi.fn(() => Promise.resolve());
    const closed = session(A, flush);
    const other = session(
      B,
      vi.fn(() => Promise.resolve()),
    );
    shell.unsaved.add(closed);
    shell.unsaved.add(other);

    await rescueRemoved(typed);

    expect(flush).toHaveBeenCalledOnce();
    expect(shell.dropSession).toHaveBeenCalledWith(closed);
    expect(shell.unsaved.has(other)).toBe(true);
  });

  it('keeps text the host refused for the next save, and drops a purged page', async () => {
    const { shell, typed } = fakeShell([]);
    const offline = session(A, () => Promise.reject(new Error('offline')));
    const purged = session(B, () =>
      Promise.reject(new Error('Page not found')),
    );
    shell.unsaved.add(offline);
    shell.unsaved.add(purged);

    await rescueRemoved(typed);

    expect(shell.unsaved.has(offline)).toBe(true);
    expect(shell.unsaved.has(purged)).toBe(false);
  });

  it('keeps an open page whose text could not be sent', async () => {
    const { shell, typed } = fakeShell([]);
    shell.current = session(A, () => Promise.reject(new Error('offline')));
    await rescueRemoved(typed);
    expect(shell.closePage).toHaveBeenCalledWith(true);
  });

  it('leaves pages that are still listed alone', async () => {
    const { shell, typed } = fakeShell([page(A, 'Here')]);
    const flush = vi.fn(() => Promise.resolve());
    shell.current = session(A, flush);
    shell.pendingRenames.set(A, 'Typing');
    await rescueRemoved(typed);
    expect(flush).not.toHaveBeenCalled();
    expect(shell.pendingRenames.get(A)).toBe('Typing');
    expect(titleDrafts()).toEqual([]);
  });
});

describe('a restored page gets its typed title back', () => {
  it('renames it once, and forgets the draft', async () => {
    const { shell, calls, typed } = fakeShell([]);
    keepTitleDraft(A, 'New title');
    keepTitleDraft(B, 'Other');

    const renamed = await applyTitleDrafts(typed, [page(A, 'Old title')]);

    expect(calls).toEqual([
      { method: 'pages.rename', params: { id: A, title: 'New title' } },
    ]);
    expect(renamed.map((p) => p.title)).toEqual(['New title']);
    // B is still in the trash: its draft waits, through a restart too.
    expect(titleDrafts().map((d) => d.id)).toEqual([B]);
    expect(shell.renames.drop).toHaveBeenCalled();
  });

  it('keeps the draft when the host refuses, and skips a title already there', async () => {
    const { shell, typed } = fakeShell([]);
    keepTitleDraft(A, 'New title');
    shell.api.call.mockRejectedValueOnce(new Error('offline'));
    expect(await applyTitleDrafts(typed, [page(A, 'Old')])).toEqual([]);
    expect(titleDrafts()).toHaveLength(1);

    expect(await applyTitleDrafts(typed, [page(A, 'New title')])).toEqual([]);
    expect(titleDrafts()).toEqual([]);
  });

  it('lets a title typed again win over the draft', async () => {
    const { shell, calls, typed } = fakeShell([]);
    keepTitleDraft(A, 'Old draft');
    shell.pendingRenames.set(A, 'Newer');
    await applyTitleDrafts(typed, [page(A, 'Stored')]);
    expect(calls).toEqual([]);
    expect(titleDrafts()).toEqual([]);
  });
});

describe('title drafts', () => {
  it('replaces by page, forgets old and broken ones, and caps the count', () => {
    keepTitleDraft(A, 'One', localStorage, 1000);
    keepTitleDraft(A, 'Two', localStorage, 2000);
    expect(titleDrafts(localStorage, 3000).map((d) => d.title)).toEqual([
      'Two',
    ]);
    const month = 31 * 24 * 60 * 60 * 1000;
    expect(titleDrafts(localStorage, 2000 + month)).toEqual([]);
    for (let i = 0; i < 60; i++)
      keepTitleDraft(`p${i}`, 't', localStorage, 5000);
    expect(titleDrafts(localStorage, 5000)).toHaveLength(50);
    localStorage.setItem('ariadne.titleDrafts', '{nope');
    expect(titleDrafts()).toEqual([]);
    dropTitleDraft(A);
  });
});
