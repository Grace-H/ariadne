import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { PageStore } from '../pages.ts';
import { ProjectStore } from '../projects.ts';
import { TaskStore } from '../tasks/store.ts';
import type { HostEvent } from '@ariadne/contracts';
import { openWorkspace } from '../workspace.ts';
import { addedAt, folderNameFor, SharedFolders } from './shared-folder.ts';
import { projectSharedFolderFeature } from './shared-folder-rpc.ts';

let dir: string;
let database: OpenedDatabase;
let projects: ProjectStore;
let store: SharedFolders;
let game: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ariadne-shared-'));
  database = openDatabase(':memory:');
  const pages = new PageStore(database.db);
  projects = new ProjectStore(database.db, pages, new TaskStore(database.db));
  store = new SharedFolders({
    db: database.db,
    projects,
    documentsFolder: join(dir, 'Documents'),
    dataFolder: join(dir, 'data'),
  });
  game = projects.create('Game', '', []).id;
});

afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true });
});

const parent = () => join(dir, 'Documents', 'Ariadne');

describe('a project’s shared folder', () => {
  it('has none until one is made or chosen', async () => {
    expect(await store.state(game)).toEqual({ projectId: game, state: 'none' });
    expect(store.pathOf(game)).toBeNull();
    expect(store.forRun(game)).toBeUndefined();
  });

  it('makes Documents/Ariadne/<project> and counts its files', async () => {
    const made = await store.make(game);
    const path = join(parent(), 'Game');
    expect(made).toEqual({
      projectId: game,
      state: 'ready',
      path,
      files: 0,
      more: false,
      newFiles: 0,
      searchInside: true,
    });
    mkdirSync(join(path, 'shots'));
    writeFileSync(join(path, 'notes.md'), 'x');
    writeFileSync(join(path, 'shots', 'one.png'), 'x');
    expect(await store.state(game)).toMatchObject({ files: 2, more: false });
  });

  it('picks another name when the folder is a file or another project’s', async () => {
    mkdirSync(parent(), { recursive: true });
    writeFileSync(join(parent(), 'Game'), 'a file');
    expect(await store.make(game)).toMatchObject({
      path: join(parent(), 'Game 2'),
    });
    const other = projects.create('Game', '', []).id;
    expect(await store.make(other)).toMatchObject({
      path: join(parent(), 'Game 3'),
    });
  });

  it('never takes over a folder that was there before', async () => {
    mkdirSync(join(parent(), 'Game'), { recursive: true });
    writeFileSync(join(parent(), 'Game', 'old.md'), 'old');
    const other = projects.create('Game', '', []).id;
    const [a, b] = await Promise.all([store.make(game), store.make(other)]);
    if (a.state !== 'ready' || b.state !== 'ready') throw new Error('not made');
    expect(a.path).not.toBe(b.path);
    for (const made of [a, b]) {
      expect(made.path).not.toBe(join(parent(), 'Game'));
      expect(made.files).toBe(0);
    }
    expect(readdirSync(join(parent(), 'Game'))).toEqual(['old.md']);
  });

  it('makes one folder when the same project is made twice at once', async () => {
    const [a, b] = await Promise.all([store.make(game), store.make(game)]);
    expect(a).toEqual(b);
    expect(readdirSync(parent())).toHaveLength(1);
  });

  it('puts a restored folder where nothing was before', async () => {
    mkdirSync(join(parent(), 'Elsewhere'), { recursive: true });
    writeFileSync(join(parent(), 'Elsewhere', 'old.md'), 'old');
    const place = await store.restorePlace(
      join(dir, 'gone', 'Elsewhere'),
      'Elsewhere',
      [],
    );
    expect(place).toBe(join(parent(), 'Elsewhere 2'));
    expect(readdirSync(place)).toEqual([]);
  });

  it('counts a partial number, without an error, at the count or time limit', async () => {
    const made = await store.make(game);
    if (made.state !== 'ready') throw new Error('not made');
    for (const name of ['a', 'b', 'c'])
      writeFileSync(join(made.path, name), 'x');
    const changed = vi.fn();
    const capped = new SharedFolders({
      db: database.db,
      projects,
      documentsFolder: join(dir, 'Documents'),
      maxCount: 2,
    });
    capped.onChange(changed);
    expect(await capped.state(game)).toMatchObject({ files: 2, more: true });
    const late = new SharedFolders({
      db: database.db,
      projects,
      documentsFolder: join(dir, 'Documents'),
      countMs: -1,
    });
    late.onChange(changed);
    expect(await late.set(game, made.path)).toMatchObject({
      state: 'ready',
      more: true,
    });
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('says a folder that went is missing, and makes it again where it was', async () => {
    const made = await store.make(game);
    if (made.state !== 'ready') throw new Error('not made');
    rmSync(made.path, { recursive: true });
    expect(await store.state(game)).toEqual({
      projectId: game,
      state: 'missing',
      path: made.path,
      searchInside: true,
    });
    expect(store.forRun(game)).toEqual({ path: made.path, present: false });
    expect(await store.make(game)).toMatchObject({
      state: 'ready',
      path: made.path,
    });
    await store.check(game);
    expect(store.forRun(game)).toEqual({ path: made.path, present: true });
  });

  it('makes a chosen folder again only where its parent still is', async () => {
    const chosen = join(dir, 'Drive', 'Designs');
    mkdirSync(chosen, { recursive: true });
    await store.set(game, chosen);
    // The drive went: it is not made on the system disk in its place.
    rmSync(join(dir, 'Drive'), { recursive: true });
    await expect(store.make(game)).rejects.toThrow(/Connect its drive/);
    // Its folder alone went: made again.
    mkdirSync(join(dir, 'Drive'));
    expect(await store.make(game)).toMatchObject({
      state: 'ready',
      path: chosen,
    });
  });

  it('shares a chosen folder that is there, and stops sharing without touching it', async () => {
    const chosen = join(dir, 'Designs');
    mkdirSync(chosen);
    writeFileSync(join(chosen, 'logo.svg'), '<svg/>');
    expect(await store.set(game, chosen)).toMatchObject({
      state: 'ready',
      path: chosen,
      files: 1,
    });
    expect(await store.set(game, null)).toEqual({
      projectId: game,
      state: 'none',
    });
    // Stopping leaves the folder and its files where they are.
    expect(
      await new SharedFolders({ db: database.db, projects }).set(game, chosen),
    ).toMatchObject({ files: 1 });
  });

  it('refuses a folder that is not there, a drive’s root, the home folder and those that hold others', async () => {
    await expect(store.set(game, join(dir, 'gone'))).rejects.toThrow(
      /is not there/,
    );
    await expect(store.set(game, parse(dir).root)).rejects.toThrow(
      /of its own/,
    );
    await expect(store.set(game, homedir())).rejects.toThrow(/of its own/);
    // Above the home folder, the folder of every project's shared folder,
    // and Ariadne's own data, in it or above it.
    await expect(store.set(game, dirname(homedir()))).rejects.toThrow(
      /of its own/,
    );
    mkdirSync(join(parent(), 'Novel'), { recursive: true });
    mkdirSync(join(dir, 'data', 'backups'), { recursive: true });
    for (const folder of [
      parent(),
      join(dir, 'Documents'),
      join(dir, 'data'),
      join(dir, 'data', 'backups'),
      dir,
    ])
      await expect(store.set(game, folder)).rejects.toThrow(/of its own/);
    await expect(
      store.set(game, join(parent(), 'Novel')),
    ).resolves.toMatchObject({ state: 'ready' });
    await expect(store.set(game, 'relative/path')).rejects.toThrow(/full path/);
  });

  it('goes with its project', async () => {
    await store.make(game);
    projects.delete(game);
    expect(() => store.pathOf(game)).not.toThrow();
    expect(store.pathOf(game)).toBeNull();
  });
});

describe('folderNameFor', () => {
  it('makes a name every system takes', () => {
    expect(folderNameFor('Space game')).toBe('Space game');
    expect(folderNameFor('A/B: C?')).toBe('A B C');
    expect(folderNameFor('  dots... ')).toBe('dots');
    expect(folderNameFor('***')).toBe('Project');
    expect(folderNameFor('CON')).toBe('CON project');
    expect(folderNameFor('x'.repeat(200))).toHaveLength(80);
  });
});

describe('the shared folder feature', () => {
  it('tells every window of each change and refuses an archived project', async () => {
    const workspace = openWorkspace(database.db, {
      documentsFolder: join(dir, 'Documents'),
    });
    const events: HostEvent[] = [];
    const { handlers } = projectSharedFolderFeature({
      workspace,
      clients: { broadcast: (event) => events.push(event) },
    });
    const made = await handlers['projects.makeSharedFolder'](
      { projectId: game },
      undefined as never,
    );
    expect(made).toMatchObject({
      state: 'ready',
      path: join(parent(), 'Game'),
    });
    expect(events).toEqual([
      { type: 'event', event: 'projects.changed', data: {} },
      { type: 'event', event: 'projects.sharedFolder', data: made },
    ]);
    expect(
      await handlers['projects.sharedFolder'](
        { projectId: game },
        undefined as never,
      ),
    ).toEqual(made);
    await handlers['projects.setSharedFolder'](
      { projectId: game, path: null },
      undefined as never,
    );
    expect(events.at(-1)).toMatchObject({ data: { state: 'none' } });
    projects.update(game, { archived: true });
    await expect(
      handlers['projects.makeSharedFolder'](
        { projectId: game },
        undefined as never,
      ),
    ).rejects.toThrow(/Restore the project/);
  });
});

describe('when a file came in', () => {
  it('is its birth time, or its last change where there is none', () => {
    expect(addedAt({ birthtimeMs: 2000, ctimeMs: 3000 })).toBe(2000);
    expect(addedAt({ birthtimeMs: 0, ctimeMs: 3000 })).toBe(3000);
  });

  // The list's last opening is kept in whole milliseconds, and Windows
  // times files finer: a file made in that millisecond is not after it.
  it('is in whole milliseconds, like the time the list was opened', () => {
    expect(addedAt({ birthtimeMs: 1000.4567, ctimeMs: 0 })).toBe(1000);
  });
});
