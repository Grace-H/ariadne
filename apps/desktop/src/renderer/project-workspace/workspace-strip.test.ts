// @vitest-environment happy-dom
import type { Project, ProjectWorkspace } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { TILE_LINES } from './parts/draw.ts';
import { fakeMemory } from '../project-memory/fake-memory.ts';
import { fakeInstructions } from '../project-instructions/fake-instructions.ts';
import { fakeShared } from '../project-shared-files/fake-shared.ts';
import { fakeRepositoryStates } from '../repository-state/fake-states.ts';
import { createWorkspaceStrip } from './workspace-strip.ts';
import { resetConnectionChecks } from '../connection-checks.ts';

const ID = '00000000-0000-4000-a000-000000000001';
const NOW = '2026-12-12T00:00:00.000Z';

const project = (
  paths: string[],
  archivedAt: string | null = null,
): Project => ({
  id: ID,
  name: 'Game',
  icon: '',
  color: null,
  pinned: false,
  position: 0,
  folders: paths.map((path) => ({ path, missing: false })),
  ai: null,
  identityId: null,
  cloudRuns: false,
  codexCloudRuns: false,
  archivedAt,
  createdAt: NOW,
  updatedAt: NOW,
});

/** A host whose answers the test settles one by one. */
function fakeHost() {
  const waiting: {
    resolve: (answer: ProjectWorkspace) => void;
    reject: (error: Error) => void;
  }[] = [];
  const call = vi.fn((method: string): Promise<unknown> => {
    // What Ready to work reads besides the folders answers at once.
    if (method === 'connections.status') return Promise.resolve(host.statuses);
    if (method === 'repositories.brings') return Promise.resolve(host.brings);
    return new Promise<ProjectWorkspace>((resolve, reject) =>
      waiting.push({ resolve, reject }),
    );
  });
  /** How many times the folders were looked at. */
  const looks = () =>
    call.mock.calls.filter(([method]) => method === 'projects.workspace')
      .length;
  const host = {
    call,
    waiting,
    looks,
    statuses: [] as unknown[],
    brings: { projectId: ID, repositories: [] as unknown[] },
  };
  return host;
}

/** `sharedKnown`: the host has told the project has no shared folder. */
function setup(sharedKnown = true) {
  const host = fakeHost();
  const editFolders = vi.fn();
  const linkFolders = vi.fn();
  const restore = vi.fn();
  const errors: unknown[] = [];
  const instructions = fakeInstructions();
  const openInstructions = vi.fn();
  const memory = fakeMemory();
  const openMemory = vi.fn();
  const tidyMemory = vi.fn();
  const shared = fakeShared();
  if (sharedKnown) shared.tell({ projectId: ID, state: 'none' });
  const openShared = vi.fn();
  const remakeShared = vi.fn();
  const editShared = vi.fn();
  const chooseShared = vi.fn();
  const findFolder = vi.fn();
  const cloneAgain = vi.fn();
  const states = fakeRepositoryStates();
  const signInAgent = vi.fn();
  const editSetup = vi.fn();
  const strip = createWorkspaceStrip({
    repositoryStates: states,
    signInAgent,
    editSetup,
    api: { call: host.call } as never,
    instructions: instructions.follower,
    memory: memory.follower,
    shared: shared.follower,
    openMemory,
    tidyMemory,
    openShared,
    remakeShared,
    editShared,
    chooseShared,
    findFolder,
    cloneAgain,
    repositories: instructions.repositories,
    editFolders,
    linkFolders,
    restore,
    openInstructions,
    onError: (error) => errors.push(error),
  });
  document.body.replaceChildren(strip.element);
  const texts = (selector: string) =>
    [...strip.element.querySelectorAll(selector)].map((e) => e.textContent);
  const tile = (key = 'repositories') =>
    strip.element.querySelector<HTMLButtonElement>(
      `button[data-focus-key="tile:${key}"]`,
    )!;
  return {
    host,
    strip,
    states,
    signInAgent,
    editSetup,
    editFolders,
    linkFolders,
    findFolder,
    cloneAgain,
    restore,
    errors,
    texts,
    tile,
    instructions,
    memory,
    openMemory,
    tidyMemory,
    openInstructions,
    shared,
    openShared,
    remakeShared,
    editShared,
    chooseShared,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const repository = (path: string, branch: string | null = 'main') => ({
  state: 'repository' as const,
  path,
  root: path,
  branch,
});

describe('the Workspace strip', () => {
  it('shows a tile for each part, the repositories once the host has looked', async () => {
    const { host, strip, texts, tile } = setup();
    strip.show(project(['/work/game', '/work/server']));
    expect(host.call).toHaveBeenCalledWith('projects.workspace', {
      projectId: ID,
    });
    expect(texts('.workspace-tile-title')).toEqual([
      'Instructions',
      'Memory',
      'Shared files',
      'Repositories',
    ]);
    expect(tile().querySelector('.workspace-tile-status')?.textContent).toBe(
      'Checking…',
    );
    host.waiting[0]!.resolve({
      projectId: ID,
      git: true,
      folders: [
        repository('/work/game'),
        repository('/work/server', 'develop'),
      ],
    });
    await settle();
    expect(tile().querySelector('.workspace-tile-status')?.textContent).toBe(
      '2 repositories',
    );
    expect(texts('.workspace-line')).toEqual(['gamemain', 'serverdevelop']);
    expect(strip.element.querySelector('.workspace-ready')).toBeNull();
  });

  it('offers to start the project’s memory, then counts its lines as the host tells it', () => {
    const { strip, tile, memory, openMemory } = setup();
    const game = project(['/work/game']);
    strip.show(game);
    const memoryTile = () => tile('memory');
    const status = () =>
      memoryTile().querySelector('.workspace-tile-status')?.textContent;
    expect(status()).toBe('Checking…');
    const state = {
      projectId: ID,
      pageId: null,
      chars: 0,
      lines: 0,
      cut: false,
      usePersonal: true,
      newNotes: 0,
    };
    memory.tell(state);
    expect(status()).toBe('Keep what you and agents learn about the project');
    expect(memoryTile().classList.contains('empty')).toBe(true);
    memoryTile().click();
    expect(openMemory).toHaveBeenCalledWith(game);

    memory.tell({ ...state, pageId: 'p1' });
    expect(status()).toBe('Nothing yet: add notes, or Remember in project');
    memory.tell({ ...state, pageId: 'p1', lines: 12, chars: 400 });
    expect(status()).toBe('12 lines, kept in mind in every chat and run');
    expect(memoryTile().getAttribute('aria-label')).toBe(
      'Memory: 12 lines, kept in mind in every chat and run. Open memory',
    );
    memory.tell({ ...state, pageId: 'p1', lines: 300, chars: 9000, cut: true });
    expect(status()).toBe(
      '300 lines: chats and runs get the first 8,000 characters',
    );
    expect(memoryTile().classList.contains('warn')).toBe(true);
    // Another project's memory leaves the strip as it is.
    memory.tell({ ...state, projectId: 'other', lines: 1 });
    expect(status()).toContain('300 lines');
  });

  it('counts new notes from agents and offers Tidy memory past the size', () => {
    const { strip, tile, memory, tidyMemory } = setup();
    const game = project(['/work/game']);
    strip.show(game);
    const news = () =>
      tile('memory').querySelector('.workspace-tile-news')?.textContent;
    const tidy = () =>
      strip.element.querySelector<HTMLButtonElement>(
        'button[data-focus-key="tile:tidy-memory"]',
      );
    const state = {
      projectId: ID,
      pageId: 'p1',
      chars: 400,
      lines: 12,
      cut: false,
      usePersonal: true,
      newNotes: 3,
    };
    memory.tell(state);
    expect(news()).toBe('3 new notes from agents');
    expect(tile('memory').getAttribute('aria-label')).toBe(
      'Memory: 12 lines, kept in mind in every chat and run, 3 new notes from agents. Open memory',
    );
    expect(tidy()).toBeNull();

    memory.tell({ ...state, newNotes: 1, lines: 300, chars: 9000, cut: true });
    expect(news()).toBe('1 new note from agents');
    tidy()!.click();
    expect(tidyMemory).toHaveBeenCalledWith(game);

    memory.tell({ ...state, newNotes: 0 });
    expect(news()).toBeUndefined();
  });

  it('offers to write instructions, then shows their size as the host tells it', () => {
    const { strip, tile, instructions, openInstructions } = setup();
    const game = project(['/work/game']);
    strip.show(game);
    expect(instructions.loaded).toEqual([ID]);
    const status = () =>
      tile('instructions').querySelector('.workspace-tile-status')?.textContent;
    expect(status()).toBe('Checking…');

    instructions.tell({
      projectId: ID,
      pageId: null,
      chars: 0,
      level: 'ok',
      followed: false,
      fileOnly: false,
      digest: null,
    });
    expect(status()).toBe(
      'Write how work is done here, for every chat and run',
    );
    expect(tile('instructions').classList.contains('empty')).toBe(true);
    expect(tile('instructions').getAttribute('aria-label')).toBe(
      'Instructions: Write how work is done here, for every chat and run. Write instructions',
    );
    tile('instructions').click();
    expect(openInstructions).toHaveBeenCalledWith(game);

    const page = '00000000-0000-4000-a000-0000000000aa';
    instructions.tell({
      projectId: ID,
      pageId: page,
      chars: 0,
      level: 'ok',
      followed: false,
      fileOnly: false,
      digest: null,
    });
    expect(status()).toBe('Not written yet: chats and runs get nothing');
    instructions.tell({
      projectId: ID,
      pageId: page,
      chars: 1_234,
      level: 'ok',
      followed: true,
      fileOnly: false,
      digest: null,
    });
    expect(status()).toBe('1,234 characters, followed in every chat and run');
    instructions.tell({
      projectId: ID,
      pageId: page,
      chars: 9_000,
      level: 'long',
      followed: true,
      fileOnly: false,
      digest: null,
    });
    expect(status()).toBe('9,000 characters: longer than advised');
    expect(tile('instructions').classList.contains('warn')).toBe(true);

    // Hidden, it stops following; another project's change draws nothing.
    strip.hide();
    instructions.tell({
      projectId: ID,
      pageId: page,
      chars: 40_000,
      level: 'cut',
      followed: true,
      fileOnly: false,
      digest: null,
    });
    expect(status()).toBe('9,000 characters: longer than advised');
  });

  it('lists a few folders and counts the rest', async () => {
    const { host, strip, texts } = setup();
    const paths = ['/a', '/b', '/c', '/d', '/e'];
    strip.show(project(paths));
    host.waiting[0]!.resolve({
      projectId: ID,
      git: true,
      folders: paths.map((path) => ({ state: 'folder', path })),
    });
    await settle();
    expect(texts('.workspace-line')).toHaveLength(TILE_LINES + 1);
    expect(texts('.workspace-line').at(-1)).toBe('2 more');
  });

  it('says what stops agents, and each fix does its job', async () => {
    const {
      host,
      strip,
      texts,
      editFolders,
      linkFolders,
      restore,
      tile,
      chooseShared,
    } = setup();
    strip.show(project([]));
    expect(texts('.workspace-ready h3')).toEqual([
      'Ready to work: 1 thing left',
    ]);
    expect(texts('.workspace-ready-text')).toEqual([
      'Agents need a folder to work in: link one, or give the project a shared folder.',
    ]);
    strip.element
      .querySelector<HTMLButtonElement>('.workspace-ready button')!
      .click();
    // Link a folder… asks for the folder here, not in Settings.
    expect(linkFolders).toHaveBeenCalledWith(
      expect.objectContaining({ id: ID }),
    );
    expect(editFolders).not.toHaveBeenCalled();
    const choose = strip.element.querySelector<HTMLButtonElement>(
      '.workspace-ready button[data-focus-key="fix:noFolder::second"]',
    )!;
    expect(choose.textContent).toBe('Choose a shared folder…');
    choose.click();
    expect(chooseShared).toHaveBeenCalledWith(
      expect.objectContaining({ id: ID }),
    );
    // An empty tile is its own start.
    expect(tile().classList.contains('empty')).toBe(true);
    tile().click();
    expect(editFolders).toHaveBeenCalledTimes(1);

    const archived = project(['/work/game'], NOW);
    strip.update(archived);
    host.waiting.at(-1)!.resolve({
      projectId: ID,
      git: true,
      folders: [repository('/work/game')],
    });
    await settle();
    expect(texts('.workspace-ready-text')).toEqual([
      'This project is archived, so agents can’t start runs in it.',
    ]);
    strip.element
      .querySelector<HTMLButtonElement>('.workspace-ready button')!
      .click();
    expect(restore).toHaveBeenCalledWith(archived);
  });

  it('makes or opens the shared folder from its tile, and fixes one that went', () => {
    const t = setup(false);
    const p = project(['/work/game']);
    t.strip.show(p);
    const status = () =>
      t.tile('shared').querySelector('.workspace-tile-status')?.textContent;
    expect(status()).toBe('Checking…');
    t.shared.tell({ projectId: ID, state: 'none' });
    expect(status()).toBe('A folder you and agents both read and write');
    expect(t.tile('shared').classList.contains('empty')).toBe(true);
    t.tile('shared').click();
    expect(t.openShared).toHaveBeenCalledWith(p);

    t.shared.tell({
      projectId: ID,
      state: 'ready',
      path: '/docs/Ariadne/Game',
      files: 24,
      more: false,
      newFiles: 0,
      searchInside: true,
    });
    expect(status()).toBe('24 files');
    expect(t.tile('shared').getAttribute('aria-label')).toBe(
      'Shared files: 24 files. Show files',
    );
    expect(t.texts('[data-focus-key="tile:shared"] .workspace-line')).toEqual([
      'Game',
    ]);

    t.shared.tell({
      projectId: ID,
      state: 'missing',
      path: '/gone/Game',
      searchInside: true,
    });
    expect(status()).toBe('Folder not found: runs start without it');
    expect(t.texts('.workspace-ready-text')).toEqual([
      'The shared folder /gone/Game wasn’t found.',
    ]);
    t.tile('shared').click();
    expect(t.editShared).toHaveBeenCalledTimes(1);
    t.strip.element
      .querySelector<HTMLButtonElement>(
        '[data-focus-key="tile:remake-shared"]',
      )!
      .click();
    t.strip.element
      .querySelector<HTMLButtonElement>('.workspace-ready button')!
      .click();
    expect(t.remakeShared).toHaveBeenCalledTimes(2);
    // Once made again, the keyboard stays on the tile it fixed.
    t.strip.element
      .querySelector<HTMLButtonElement>(
        '[data-focus-key="tile:remake-shared"]',
      )!
      .focus();
    t.shared.tell({
      projectId: ID,
      state: 'ready',
      path: '/gone/Game',
      files: 0,
      more: false,
      newFiles: 0,
      searchInside: true,
    });
    expect((document.activeElement as HTMLElement).dataset['focusKey']).toBe(
      'tile:shared',
    );
  });

  it('lets a project with no linked folder work in its shared folder', () => {
    const t = setup();
    t.strip.show(project([]));
    expect(t.texts('.workspace-ready h3')).toHaveLength(1);
    t.shared.tell({
      projectId: ID,
      state: 'ready',
      path: '/docs/Ariadne/Game',
      files: 0,
      more: false,
      newFiles: 0,
      searchInside: true,
    });
    expect(t.texts('.workspace-ready h3')).toEqual([]);
  });

  it('names a linked folder that is gone', async () => {
    const { host, strip, texts } = setup();
    strip.show(project(['/work/game', '/mnt/art']));
    host.waiting[0]!.resolve({
      projectId: ID,
      git: true,
      folders: [
        repository('/work/game'),
        { state: 'missing', path: '/mnt/art' },
      ],
    });
    await settle();
    expect(texts('.workspace-ready h3')).toEqual([
      'Ready to work: 1 thing left',
    ]);
    expect(texts('.workspace-ready-text')).toEqual([
      'The folder /mnt/art wasn’t found.',
    ]);
    // Linked by hand, so no address to clone it again from.
    expect(texts('.workspace-ready button')).toEqual(['Find it…']);
  });

  it('offers Find it and Clone again for a folder that went missing, on the tile and in Ready to work', async () => {
    const { host, strip, texts, findFolder, cloneAgain } = setup();
    const cloned = {
      path: '/mnt/art',
      missing: true,
      cloned: { url: 'https://github.com/acme/art', defaultBranch: 'main' },
    };
    const linked = {
      ...project(['/work/game']),
      folders: [{ path: '/work/game', missing: false }, cloned],
    };
    strip.show(linked);
    host.waiting[0]!.resolve({
      projectId: ID,
      git: true,
      folders: [
        repository('/work/game'),
        { state: 'missing', path: '/mnt/art' },
      ],
    });
    await settle();
    expect(texts('.workspace-line-detail')).toContain('Folder not found');
    expect(texts('.workspace-repair button')).toEqual([
      'Find it…',
      'Clone again…',
    ]);
    expect(texts('.workspace-ready button')).toEqual([
      'Find it…',
      'Clone again…',
    ]);
    const buttons = strip.element.querySelectorAll<HTMLButtonElement>(
      '.workspace-repair button',
    );
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Find art');
    expect(buttons[1]!.getAttribute('aria-label')).toBe('Clone art again');
    buttons[0]!.click();
    expect(findFolder).toHaveBeenCalledWith(linked, '/mnt/art');
    buttons[1]!.click();
    expect(cloneAgain).toHaveBeenCalledWith(linked, cloned, buttons[1]);
  });

  it('looks at the folders again when one is found or cloned again in the same place', async () => {
    const { host, strip } = setup();
    const gone = project(['/mnt/art']);
    gone.folders[0]!.missing = true;
    strip.show(gone);
    host.waiting[0]!.resolve({
      projectId: ID,
      git: true,
      folders: [{ state: 'missing', path: '/mnt/art' }],
    });
    await settle();
    expect(host.looks()).toBe(1);
    // The same path, now there: the host says so after the clone.
    strip.update(project(['/mnt/art']));
    expect(host.looks()).toBe(2);
  });

  it('offers no repair for a folder gone in an archived project', async () => {
    const { host, strip, texts } = setup();
    strip.show(project(['/mnt/art'], NOW));
    host.waiting[0]!.resolve({
      projectId: ID,
      git: true,
      folders: [{ state: 'missing', path: '/mnt/art' }],
    });
    await settle();
    expect(texts('.workspace-repair button')).toEqual([]);
  });

  it('keeps the keyboard in the strip when a fix is done', async () => {
    const { host, strip } = setup();
    strip.show(project([]));
    const fix = strip.element.querySelector<HTMLButtonElement>(
      '.workspace-ready button',
    )!;
    fix.focus();
    strip.update(project(['/work/game']));
    host.waiting.at(-1)!.resolve({
      projectId: ID,
      git: true,
      folders: [repository('/work/game')],
    });
    await settle();
    expect(strip.element.querySelector('.workspace-ready')).toBeNull();
    expect(document.activeElement).toBe(strip.element.querySelector('h2'));
  });

  it('says when the folders could not be checked, and tries again', async () => {
    const { host, strip, tile, texts } = setup();
    strip.show(project(['/work/game']));
    host.waiting[0]!.reject(new Error('The host is not running.'));
    await settle();
    expect(tile().querySelector('.workspace-tile-status')?.textContent).toBe(
      'Couldn’t check the folders',
    );
    expect(texts('.workspace-failed span')).toEqual([
      'Couldn’t check the folders: The host is not running.',
    ]);
    strip.element
      .querySelector<HTMLButtonElement>('.workspace-failed button')!
      .click();
    expect(host.looks()).toBe(2);
    host.waiting[1]!.resolve({
      projectId: ID,
      git: true,
      folders: [repository('/work/game')],
    });
    await settle();
    expect(strip.element.querySelector('.workspace-failed')).toBeNull();
    expect(tile().getAttribute('aria-label')).toBe(
      'Repositories: 1 repository. Change linked folders',
    );
  });

  it('shows no failure of another project', async () => {
    const { host, strip, tile } = setup();
    strip.show(project(['/work/game']));
    host.waiting[0]!.reject(new Error('Offline'));
    await settle();
    strip.update({
      ...project(['/work/novel']),
      id: '00000000-0000-4000-a000-000000000009',
    });
    expect(tile().querySelector('.workspace-tile-status')?.textContent).toBe(
      'Checking…',
    );
    expect(strip.element.querySelector('.workspace-failed')).toBeNull();
  });

  it('looks again only when the folders change, or the window comes back', async () => {
    const { host, strip } = setup();
    const p = project(['/work/game']);
    strip.show(p);
    strip.update({ ...p, name: 'Renamed' });
    expect(host.looks()).toBe(1);
    strip.update(project(['/work/game', '/work/art']));
    expect(host.looks()).toBe(2);
    // A look is on its way: focus starts no other.
    window.dispatchEvent(new Event('focus'));
    expect(host.looks()).toBe(2);
    host.waiting[1]!.resolve({ projectId: ID, git: true, folders: [] });
    await settle();
    window.dispatchEvent(new Event('focus'));
    expect(host.looks()).toBe(3);
    host.waiting[2]!.resolve({ projectId: ID, git: true, folders: [] });
    await settle();
    strip.hide();
    window.dispatchEvent(new Event('focus'));
    expect(host.looks()).toBe(3);
  });

  it('drops an answer that comes after a newer question or after it closes', async () => {
    const { host, strip, tile } = setup();
    strip.show(project(['/work/game']));
    strip.update(project(['/work/game', '/work/art']));
    host.waiting[1]!.resolve({
      projectId: ID,
      git: true,
      folders: [repository('/work/game'), repository('/work/art')],
    });
    await settle();
    host.waiting[0]!.resolve({
      projectId: ID,
      git: true,
      folders: [repository('/work/game')],
    });
    await settle();
    expect(tile().querySelector('.workspace-tile-status')?.textContent).toBe(
      '2 repositories',
    );
    strip.hide();
    void strip.refresh();
    expect(host.looks()).toBe(2);
  });

  it('asks once whether to follow a repository’s instruction files, with their first lines', () => {
    const { strip, instructions, texts } = setup();
    strip.show(project(['/work/game']));
    const repo = {
      root: '/work/game',
      name: 'game',
      files: ['CLAUDE.md', 'AGENTS.md'],
      chars: 20,
      preview: '# Game\nUse tabs.',
      follow: 'ask' as const,
    };
    instructions.tellRepositories({
      projectId: ID,
      repositories: [
        repo,
        { ...repo, root: '/work/empty', name: 'empty', files: [] },
      ],
    });
    expect(texts('.workspace-ask h3')).toEqual(['Follow game’s instructions?']);
    expect(texts('.workspace-ask-preview')).toEqual(['# Game\nUse tabs.']);
    const yes = strip.element.querySelector<HTMLButtonElement>(
      'button[data-focus-key="ask:yes:/work/game"]',
    )!;
    yes.focus();
    yes.click();
    expect(instructions.followed).toEqual([
      { projectId: ID, root: '/work/game', follow: true },
    ]);
    // Answered: the question goes, and the keyboard stays in the strip.
    expect(strip.element.querySelector('.workspace-ask')).toBeNull();
    expect(document.activeElement?.id).toBe('workspace-title');
  });

  it('asks nothing in an archived project', () => {
    const { strip, instructions } = setup();
    strip.show({
      ...project(['/work/game']),
      archivedAt: '2026-12-12T00:00:00.000Z',
    });
    instructions.tellRepositories({
      projectId: ID,
      repositories: [
        {
          root: '/work/game',
          name: 'game',
          files: ['AGENTS.md'],
          chars: 5,
          preview: 'Rules',
          follow: 'ask',
        },
      ],
    });
    expect(strip.element.querySelector('.workspace-ask')).toBeNull();
  });
});

const signedIn = {
  id: 'claude',
  found: '/usr/bin/claude',
  version: '2.1.0',
  signedIn: true,
  account: 'me@example.com',
  problem: null,
  fixes: [],
};

const repositoryState = (setup: Record<string, unknown>) => ({
  projectId: ID,
  git: true,
  repositories: [
    {
      root: '/work/game',
      folders: ['/work/game'],
      name: 'game',
      branch: 'main',
      defaultBranch: 'main',
      comparedWith: null,
      ahead: 0,
      behind: 0,
      changes: 0,
      remote: true,
      fetchedAt: null,
      branchStart: 'default',
      setup: {
        command: null,
        suggested: null,
        copy: [],
        candidates: [],
        ...setup,
      },
    },
  ],
});

describe('Ready to work: accounts, setup and what the repository brings', () => {
  const READY = '.workspace-ready';
  const open = async (
    configure: (host: ReturnType<typeof setup>['host']) => void = () => {},
  ) => {
    resetConnectionChecks();
    const world = setup();
    configure(world.host);
    world.strip.show(project(['/work/game']));
    world.host.waiting[0]?.resolve({
      projectId: ID,
      git: true,
      folders: [repository('/work/game')],
    });
    await settle();
    return world;
  };

  it('names the account runs use, and ticks Ready to work through', async () => {
    const { host, strip } = await open((h) => {
      h.statuses = [signedIn];
    });
    await settle();
    const block = strip.element.querySelector(READY)!;
    expect(block.querySelector('h3')!.textContent).toBe('Ready to work');
    expect(block.textContent).toContain(
      'Runs use Claude Code on your Claude subscription as me@example.com.',
    );
    expect(host.call).toHaveBeenCalledWith('connections.status');
  });

  it('says when the agent is signed out and takes the user to its Sign in', async () => {
    const { strip, signInAgent } = await open((h) => {
      h.statuses = [{ ...signedIn, signedIn: false, problem: 'Not signed in' }];
    });
    await settle();
    const block = strip.element.querySelector(READY)!;
    expect(block.querySelector('h3')!.textContent).toBe(
      'Ready to work: 1 thing left',
    );
    expect(block.textContent).toContain('isn’t signed in');
    block.querySelector<HTMLButtonElement>('button')!.click();
    expect(signInAgent).toHaveBeenCalledWith('claude');
  });

  it('follows the project’s default agent', async () => {
    const world = await open((h) => {
      h.statuses = [
        signedIn,
        {
          ...signedIn,
          id: 'codex',
          found: null,
          signedIn: null,
          account: null,
        },
      ];
    });
    await settle();
    world.strip.update({
      ...project(['/work/game']),
      runDefaults: {
        harness: 'codex',
        model: null,
        permissionMode: 'acceptEdits',
        queue: false,
      },
    });
    expect(world.strip.element.querySelector(READY)!.textContent).toContain(
      'Codex isn’t installed on this computer',
    );
  });

  it('asks for a setup command a lock file calls for, and keeps the suggestion on one click', async () => {
    const { strip, states } = await open((h) => {
      h.statuses = [signedIn];
    });
    states.tell(
      repositoryState({
        suggested: { command: 'pnpm install', file: 'pnpm-lock.yaml' },
      }) as never,
    );
    const block = strip.element.querySelector(READY)!;
    expect(block.textContent).toContain(
      'game has a pnpm-lock.yaml but no setup command',
    );
    const use = [...block.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Use'),
    )!;
    expect(use.textContent).toBe('Use “pnpm install”');
    use.click();
    expect(states.setSetup).toHaveBeenCalledWith(ID, '/work/game', {
      command: 'pnpm install',
    });
  });

  it('shows what a failed setup printed, retries it, and ignores a failure of an older command', async () => {
    const { strip, states } = await open((h) => {
      h.statuses = [signedIn];
    });
    const last = {
      command: 'pnpm install',
      ok: false,
      output: 'ERR_PNPM_FETCH no network',
      at: NOW,
    };
    states.tell(repositoryState({ command: 'pnpm install', last }) as never);
    const block = strip.element.querySelector(READY)!;
    expect(block.textContent).toContain(
      'Setting up game with “pnpm install” failed.',
    );
    expect(block.querySelector('pre')!.textContent).toBe(
      'ERR_PNPM_FETCH no network',
    );
    const retry = [...block.querySelectorAll('button')].find(
      (b) => b.textContent === 'Retry',
    )!;
    retry.click();
    expect(states.runSetup).toHaveBeenCalledWith(ID, '/work/game');
    expect(
      strip.element.querySelector('button[aria-disabled="true"]')!.textContent,
    ).toBe('Running setup…');
    await settle();
    // The command was changed since: the old failure says nothing of the new one.
    states.tell(repositoryState({ command: 'npm ci', last }) as never);
    expect(strip.element.querySelector(READY)!.textContent).not.toContain(
      'failed',
    );
  });

  it('lists what the repository brings', async () => {
    const { strip } = await open((h) => {
      h.statuses = [signedIn];
      h.brings = {
        projectId: ID,
        repositories: [
          {
            root: '/work/game',
            name: 'game',
            mcpServers: ['db', 'github'],
            skills: ['review'],
            hooks: [],
          },
        ],
      };
    });
    await settle();
    expect(strip.element.querySelector(READY)!.textContent).toContain(
      'game brings 2 MCP servers (db, github), 1 skill (review).',
    );
  });
});
