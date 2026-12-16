// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCloneUi } from './clone-ui.ts';

const PROJECT = { id: '00000000-0000-4000-a000-000000000001', name: 'Game' };
const gone = (cloned = true) => ({
  path: '/code/game',
  missing: true,
  ...(cloned
    ? {
        cloned: {
          url: 'https://github.com/acme/game',
          defaultBranch: 'main',
        },
      }
    : {}),
});

function setup(picked: string[] = ['/mnt/new/game']) {
  const taken: Project[] = [];
  const notices: { text: string; run?: () => void }[] = [];
  const call = vi.fn((method: string, params: unknown) => {
    void params;
    if (method === 'repositories.clones') return Promise.resolve([]);
    if (method === 'projects.moveFolder')
      return Promise.resolve({ ...PROJECT, folders: [] });
    // The dialog asks where a clone would go.
    return Promise.resolve({
      folder: '/code/game',
      taken: false,
      identityName: 'Work',
      github: null,
    });
  });
  const errors: unknown[] = [];
  const ui = createCloneUi({
    api: {
      call,
      pickFolders: vi.fn(() => Promise.resolve(picked)),
      openFolder: vi.fn(),
      onHostEvent: () => () => {},
      getHostState: () => new Promise(() => {}),
      onHostState: () => () => {},
    } as never,
    showNotice: (text, action) =>
      notices.push({ text, ...(action ? { run: action.run } : {}) }),
    onError: (error) => errors.push(error),
    openSettings: vi.fn(),
    openFolders: vi.fn(),
    take: (project) => taken.push(project),
  });
  return { ui, call, taken, notices, errors };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => document.body.replaceChildren());

describe('finding and cloning again a folder that went missing', () => {
  it('moves the link to the folder picked, with Undo', async () => {
    const t = setup();
    await t.ui.find(PROJECT, '/code/game');
    expect(t.call).toHaveBeenCalledWith('projects.moveFolder', {
      id: PROJECT.id,
      path: '/code/game',
      to: '/mnt/new/game',
    });
    expect(t.taken).toHaveLength(1);
    expect(t.notices[0]?.text).toBe(
      'Linked /mnt/new/game in place of /code/game.',
    );
    t.notices[0]?.run?.();
    await settle();
    expect(t.call).toHaveBeenLastCalledWith('projects.moveFolder', {
      id: PROJECT.id,
      path: '/mnt/new/game',
      to: '/code/game',
    });
    expect(t.taken).toHaveLength(2);
  });

  it('changes nothing when no folder is picked', async () => {
    const t = setup([]);
    await t.ui.find(PROJECT, '/code/game');
    expect(t.call).not.toHaveBeenCalled();
    expect(t.taken).toEqual([]);
  });

  it('opens the dialog on the recorded address and place, taking the missing folder’s place', async () => {
    const t = setup();
    const opener = document.createElement('button');
    document.body.append(opener);
    t.ui.again(PROJECT, gone(), opener);
    await settle();
    const dialog = document.querySelector('.clone-dialog')!;
    expect(dialog.querySelector('h2')?.textContent).toBe(
      'Clone again into Game',
    );
    expect(dialog.querySelector<HTMLInputElement>('input')?.value).toBe(
      'https://github.com/acme/game',
    );
  });

  it('opens nothing for a folder with no recorded address', () => {
    const t = setup();
    t.ui.again(PROJECT, gone(false), null);
    expect(document.querySelector('.clone-dialog')).toBeNull();
  });
});
