// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { filesText, openDeleteProject } from './delete-dialog.ts';

const PROJECT = { id: '00000000-0000-4000-a000-000000000001', name: 'Game' };

function setup(
  folder:
    | { state: 'none' }
    | { state: 'ready'; files: number | null; more?: boolean } = {
    state: 'none',
  },
  entries = ['/docs/Game/a.txt', '/docs/Game/b'],
) {
  const opener = document.createElement('button');
  document.body.append(opener);
  const calls: { method: string; params: unknown }[] = [];
  const trashed: string[] = [];
  const deleted = vi.fn();
  const errors: unknown[] = [];
  openDeleteProject({
    api: {
      call: ((method: string, params: unknown) => {
        calls.push({ method, params });
        switch (method) {
          case 'projects.sharedFolder':
            return Promise.resolve(
              folder.state === 'none'
                ? { projectId: PROJECT.id, state: 'none' }
                : {
                    projectId: PROJECT.id,
                    path: '/docs/Game',
                    more: false,
                    newFiles: 0,
                    searchInside: false,
                    ...folder,
                  },
            );
          case 'sharedFiles.list':
            return Promise.resolve({
              entries: entries.map((path) => ({ path })),
              truncated: false,
            });
          case 'sharedFiles.delete':
            return Promise.resolve({ token: 'token-1' });
          default:
            return Promise.resolve({ deleted: PROJECT.id });
        }
      }) as never,
      trashSharedFiles: (token: string) => {
        trashed.push(token);
        return Promise.resolve();
      },
    },
    project: PROJECT,
    opener,
    onDeleted: deleted,
    onError: (error) => errors.push(error),
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const press = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('.dialog button')]
      .find((each) => each.textContent === name)!
      .click();
  return { opener, calls, trashed, deleted, errors, settle, press };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('filesText', () => {
  it('counts files in words', () => {
    expect(filesText({ files: 1, more: false })).toBe('1 file');
    expect(filesText({ files: 2500, more: false })).toBe('2,500 files');
    expect(filesText({ files: 2000, more: true })).toBe(
      'more than 2,000 files',
    );
    expect(filesText({ files: null, more: false })).toBe('its files');
  });
});

describe('Delete project', () => {
  it('starts on Cancel and says what stays and what goes', () => {
    setup();
    expect(document.querySelector('.dialog-title')?.textContent).toBe(
      'Delete Game?',
    );
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(
      document.querySelector('.delete-project-body')?.textContent,
    ).toContain('Repository folders are never touched');
    // No shared folder: nothing to ask about it.
    expect(document.querySelector<HTMLElement>('.delete-folder')?.hidden).toBe(
      true,
    );
  });

  it('keeps the shared folder unless told otherwise', async () => {
    const t = setup({ state: 'ready', files: 12 });
    await t.settle();
    expect(document.querySelector('.delete-folder legend')?.textContent).toBe(
      'Shared folder: /docs/Game (12 files)',
    );
    expect(
      document.querySelector<HTMLInputElement>('input[value="keep"]')!.checked,
    ).toBe(true);
    t.press('Delete project');
    await t.settle();
    expect(t.calls.at(-1)).toEqual({
      method: 'projects.delete',
      params: { id: PROJECT.id },
    });
    expect(t.trashed).toEqual([]);
    expect(t.deleted).toHaveBeenCalled();
    expect(document.querySelector('.dialog')).toBeNull();
  });

  it('moves the shared folder’s files to the trash first when asked', async () => {
    const t = setup({ state: 'ready', files: 2 });
    await t.settle();
    document.querySelector<HTMLInputElement>('input[value="trash"]')!.click();
    t.press('Delete project');
    await t.settle();
    expect(t.calls.map((call) => call.method)).toEqual([
      'projects.sharedFolder',
      'sharedFiles.list',
      'sharedFiles.delete',
      'projects.delete',
    ]);
    expect(t.calls[2]?.params).toEqual({
      projectId: PROJECT.id,
      paths: ['/docs/Game/a.txt', '/docs/Game/b'],
    });
    expect(t.trashed).toEqual(['token-1']);
    expect(t.calls[3]?.params).toEqual({
      id: PROJECT.id,
      removeSharedFolder: true,
    });
  });

  it('cancels with Escape and gives the keyboard back, deleting nothing', () => {
    const t = setup();
    document
      .querySelector('.dialog')!
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
    expect(document.querySelector('.dialog')).toBeNull();
    expect(document.activeElement).toBe(t.opener);
    expect(t.calls.some((call) => call.method === 'projects.delete')).toBe(
      false,
    );
  });
});
