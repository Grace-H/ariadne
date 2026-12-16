// @vitest-environment happy-dom
import type { RepositoryClone } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openCloneDialog } from './clone-dialog.ts';
import { fakeClones } from './fake-clones.ts';
import { testClone } from './test-clone.ts';

const PROJECT = { id: '00000000-0000-4000-a000-000000000001', name: 'Game' };

function setup() {
  const clones = fakeClones();
  const started: {
    address: string;
    folder: string;
    setup?: boolean | undefined;
  }[] = [];
  clones.follower.start = (_projectId, address, folder, extra) => {
    started.push({ address, folder, setup: extra?.setup });
    const clone = testClone({ phase: 'starting', percent: null, detail: '' });
    clones.tell([clone]);
    return Promise.resolve(clone);
  };
  const opener = document.createElement('button');
  document.body.append(opener);
  const openIdentities = vi.fn();
  const picked: string[][] = [];
  const dialog = openCloneDialog({
    api: {
      call: (method: string, params: { name: string; parent?: string }) => {
        if (method === 'repositories.githubList')
          return Promise.resolve({
            status: 'ok',
            message: '',
            note: '',
            identityName: 'Work',
            identityId: 'id-1',
            login: 'work',
            repositories: [
              {
                fullName: 'acme/game',
                url: 'https://github.com/acme/game',
                isPrivate: true,
                pushedAt: '2026-12-01T10:00:00.000Z',
                description: '',
              },
            ],
          });
        if (method !== 'repositories.cloneTarget')
          return Promise.reject(new Error(method));
        return Promise.resolve({
          folder: `${params.parent ?? '/home/me/Code'}/${params.name}`,
          taken: false,
          identityName: 'Work',
          github: 'work',
        });
      },
      pickFolders: () => Promise.resolve(picked.shift() ?? []),
      openFolder: vi.fn(() => Promise.resolve()),
    } as never,
    clones: clones.follower,
    project: PROJECT,
    opener,
    openIdentities,
    onError: (error) => {
      throw error;
    },
  });
  const box = () => document.querySelector<HTMLElement>('.clone-dialog')!;
  const title = () => box().querySelector('.dialog-title')?.textContent;
  const address = () =>
    document.querySelector<HTMLInputElement>('#clone-address')!;
  const press = (label: string) =>
    [...box().querySelectorAll('button')]
      .find((b) => b.textContent === label)!
      .click();
  const type = async (text: string) => {
    address().value = text;
    address().dispatchEvent(new Event('input'));
    await vi.waitFor(() =>
      expect(document.querySelector('#clone-folder')?.textContent).toMatch(
        /^\//,
      ),
    );
  };
  const tell = (fields: Partial<RepositoryClone>) =>
    clones.tell([testClone(fields)]);
  return {
    clones,
    started,
    opener,
    openIdentities,
    picked,
    dialog,
    box,
    title,
    address,
    press,
    type,
    tell,
  };
}

afterEach(() => document.body.replaceChildren());

describe('Add repository…', () => {
  it('works out the folder and who it clones as from the address', async () => {
    const t = setup();
    expect(t.title()).toBe('Add repository to Game');
    expect(document.activeElement).toBe(t.address());
    await t.type('acme/game');
    expect(document.querySelector('#clone-folder')?.textContent).toBe(
      '/home/me/Code/game',
    );
    expect(document.querySelector('#clone-who')?.textContent).toBe(
      'Clones as Work (GitHub: work).',
    );
    t.picked.push(['/data/repos']);
    t.press('Change…');
    await vi.waitFor(() =>
      expect(document.querySelector('#clone-folder')?.textContent).toBe(
        '/data/repos/game',
      ),
    );
  });

  it('fills the address and folder from a repository picked on GitHub', async () => {
    const t = setup();
    t.press('Choose from GitHub…');
    expect(t.title()).toBe('Choose a repository for Game');
    await vi.waitFor(() =>
      expect(document.querySelectorAll('button.github-repo').length).toBe(1),
    );
    (document.querySelector('button.github-repo') as HTMLElement).click();
    expect(t.title()).toBe('Add repository to Game');
    expect(t.address().value).toBe('https://github.com/acme/game');
    await vi.waitFor(() =>
      expect(document.querySelector('#clone-folder')?.textContent).toBe(
        '/home/me/Code/game',
      ),
    );
    expect(document.activeElement?.textContent).toBe('Clone');
  });

  it('shows the list with an empty search each time', async () => {
    const t = setup();
    t.press('Choose from GitHub…');
    const search = () =>
      document.querySelector<HTMLInputElement>('#clone-github-search')!;
    search().value = 'game';
    t.press('Back');
    t.press('Choose from GitHub…');
    expect(search().value).toBe('');
    await vi.waitFor(() =>
      expect(document.querySelectorAll('button.github-repo').length).toBe(1),
    );
  });

  it('goes back from the list to the address with the keyboard on the button', () => {
    const t = setup();
    t.press('Choose from GitHub…');
    t.press('Back');
    expect(t.title()).toBe('Add repository to Game');
    expect(document.activeElement?.id).toBe('clone-choose-github');
    expect(t.address().value).toBe('');
  });

  it('says what is wrong with an address instead of cloning', () => {
    const t = setup();
    t.address().value = 'ext::sh -c touch';
    t.press('Clone');
    expect(t.address().getAttribute('aria-invalid')).toBe('true');
    expect(document.querySelector('.field-problem')?.textContent).toMatch(
      /https or SSH address/,
    );
    expect(t.started).toEqual([]);
  });

  it('follows the clone through its phases to Done, and gives the keyboard back', async () => {
    const t = setup();
    await t.type('https://github.com/acme/game');
    t.press('Clone');
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    expect(t.started).toEqual([
      {
        address: 'https://github.com/acme/game',
        folder: '/home/me/Code/game',
        setup: false,
      },
    ]);
    t.tell({ phase: 'receiving', percent: 37 });
    expect(t.box().querySelector('.clone-phase')?.textContent).toBe(
      'Downloading',
    );
    expect(t.box().querySelector('progress')?.value).toBe(37);
    t.tell({ state: 'done', defaultBranch: 'main', warning: 'No Git LFS.' });
    expect(t.title()).toBe('Cloned game');
    expect(t.box().textContent).toContain('Its default branch is main.');
    expect(t.box().textContent).toContain('No Git LFS.');
    expect(document.activeElement?.textContent).toBe('Done');
    // Settings drew a new Add repository… meanwhile.
    const drawn = document.createElement('button');
    drawn.id = 'project-settings-add-repository';
    t.opener.id = drawn.id;
    t.opener.replaceWith(drawn);
    t.press('Done');
    expect(document.querySelector('.clone-dialog')).toBeNull();
    expect(document.activeElement).toBe(drawn);
  });

  it('closes while cloning without stopping it, and Cancel clone stops it', async () => {
    const t = setup();
    await t.type('acme/game');
    t.press('Clone');
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    t.press('Cancel clone');
    expect(t.clones.calls).toEqual([`cancel:${testClone().id}`]);
    t.tell({ state: 'cancelled' });
    expect(t.title()).toBe('Add repository to Game');
    expect(t.address().value).toBe('acme/game');
    t.box().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(document.querySelector('.clone-dialog')).toBeNull();
  });

  it('offers the fix for a failure: Sign in as the identity', async () => {
    const t = setup();
    await t.type('acme/secret');
    t.press('Clone');
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    t.tell({
      state: 'failed',
      problem: { kind: 'access', message: 'Work can’t get secret.' },
    });
    expect(t.title()).toBe('Couldn’t clone game');
    expect(t.box().querySelector('[role="alert"]')?.textContent).toBe(
      'Work can’t get secret.',
    );
    t.press('Sign in as Work');
    expect(t.openIdentities).toHaveBeenCalled();
    expect(document.querySelector('.clone-dialog')).toBeNull();
  });

  it('goes back to the form to try again, dismissing the failed clone', async () => {
    const t = setup();
    await t.type('acme/game');
    t.press('Clone');
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    t.tell({
      state: 'failed',
      problem: { kind: 'offline', message: 'Offline.' },
    });
    t.press('Try again');
    expect(t.title()).toBe('Add repository to Game');
    expect(t.clones.calls).toEqual([`dismiss:${testClone().id}`]);
    expect(document.activeElement?.textContent).toBe('Clone');
  });

  it('starts one clone when Enter and Clone come together, with the address as typed', async () => {
    const t = setup();
    await t.type('acme/game');
    t.address().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    t.address().value = 'acme/other';
    t.address().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    expect(t.started).toEqual([
      { address: 'acme/game', folder: '/home/me/Code/game', setup: false },
    ]);
  });

  it('clears who and the folder’s problem when the address stops being one', async () => {
    const t = setup();
    await t.type('acme/game');
    t.address().value = 'acme';
    t.address().dispatchEvent(new Event('input'));
    await vi.waitFor(() =>
      expect(document.querySelector('#clone-who')?.textContent).toBe(''),
    );
    expect(document.querySelector('#clone-folder')?.textContent).toBe(
      'Type an address to see where it goes.',
    );
  });

  it('only closes a clone that finished without its project: there is nothing to fix', async () => {
    const t = setup();
    await t.type('acme/game');
    t.press('Clone');
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    t.tell({
      state: 'failed',
      problem: { kind: 'project', message: 'The project was deleted.' },
    });
    const pressable = [...t.box().querySelectorAll('button')].map(
      (b) => b.textContent,
    );
    expect(pressable).toEqual(['Close']);
    expect(document.activeElement?.textContent).toBe('Close');
  });

  it('sets up after cloning only when the box is ticked', async () => {
    const t = setup();
    const box = () => document.querySelector<HTMLInputElement>('#clone-setup')!;
    expect(box().checked).toBe(false);
    expect(
      document.querySelector('label[for="clone-setup"]')?.textContent,
    ).toContain('Set up after cloning');
    await t.type('acme/game');
    box().checked = true;
    t.press('Clone');
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    expect(t.started).toEqual([
      { address: 'acme/game', folder: '/home/me/Code/game', setup: true },
    ]);
  });

  it('names the setup step while it runs', async () => {
    const t = setup();
    await t.type('acme/game');
    t.press('Clone');
    await vi.waitFor(() => expect(t.title()).toBe('Cloning game'));
    t.tell({ phase: 'setup', percent: null, detail: '' });
    expect(t.box().querySelector('.clone-phase')?.textContent).toBe(
      'Setting up',
    );
  });
});
