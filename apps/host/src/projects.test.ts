import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_SIDEBAR, sidebarParts } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import { PageStore } from './pages.ts';
import { isInside, ProjectError, ProjectStore } from './projects.ts';
import { TaskStore } from './tasks/store.ts';
import { TemplateService } from './templates.ts';

let database: OpenedDatabase;
let pages: PageStore;
let tasks: TaskStore;
let projects: ProjectStore;
let folder: string;

beforeEach(() => {
  database = openDatabase(':memory:');
  pages = new PageStore(database.db);
  tasks = new TaskStore(database.db);
  projects = new ProjectStore(database.db, pages, tasks);
  folder = mkdtempSync(join(tmpdir(), 'ariadne-project-'));
});
afterEach(() => {
  database.close();
  rmSync(folder, { recursive: true, force: true });
});

/** Top-level page titles of a project, in order. */
function roots(projectId: string | null): string[] {
  return pages
    .list()
    .filter((p) => p.parentId === null && p.projectId === projectId)
    .sort((a, b) => a.position - b.position)
    .map((p) => p.title);
}

describe('ProjectStore', () => {
  it('creates projects in order with their folders, and reports missing ones', async () => {
    const gone = join(folder, 'not-there');
    const created = projects.create(' Game A ', '🎮', [
      folder,
      `${folder}/`,
      gone,
    ]);
    const b = projects.create('Game B');
    expect(created).toMatchObject({ name: 'Game A', icon: '🎮', position: 0 });
    // Folders are checked in the background, and clients told of changes.
    const heard: unknown[] = [];
    projects.onChange(() => heard.push('changed'));
    await projects.folderChecks();
    expect(heard).toEqual(['changed']);
    const a = projects.get(created.id);
    expect(a.folders).toEqual([
      { path: folder, missing: false },
      { path: gone, missing: true },
    ]);
    expect(b.position).toBe(1);
    expect(projects.list().map((p) => p.name)).toEqual(['Game A', 'Game B']);
  });

  it('refuses relative folders', () => {
    expect(() => projects.create('A', '', ['games/a'])).toThrow(ProjectError);
    const a = projects.create('A');
    expect(() => projects.addFolder(a.id, './a')).toThrow(
      'A linked folder needs a full path',
    );
  });

  it('links and unlinks folders without touching them', async () => {
    const a = projects.create('A');
    const other = join(folder, 'other');
    projects.addFolder(a.id, folder);
    projects.addFolder(a.id, other);
    // Linking the same folder again changes nothing.
    expect(projects.addFolder(a.id, `${folder}/.`).folders).toHaveLength(2);
    projects.removeFolder(a.id, folder);
    await projects.folderChecks();
    expect(projects.get(a.id).folders).toEqual([
      { path: other, missing: true },
    ]);
    expect(projects.removeFolder(a.id, '/nowhere').folders).toHaveLength(1);
  });

  it('links a cloned folder with where it came from, and keeps that for one linked already', () => {
    const a = projects.create('A');
    const linked = projects.linkClone(a.id, folder, {
      url: 'https://github.com/acme/game',
      defaultBranch: 'main',
    });
    expect(linked.folders).toEqual([
      {
        path: folder,
        missing: false,
        cloned: { url: 'https://github.com/acme/game', defaultBranch: 'main' },
      },
    ]);
    const other = join(folder, 'other');
    projects.addFolder(a.id, other);
    expect(
      projects.linkClone(a.id, other, { url: 'git@x:y/z', defaultBranch: null })
        .folders[1],
    ).toMatchObject({ cloned: { url: 'git@x:y/z', defaultBranch: null } });
    expect(projects.get(a.id).folders).toHaveLength(2);
  });

  it('moves a link to where the folder went, keeping its place and where it was cloned from', () => {
    const a = projects.create('A');
    const first = join(folder, 'first');
    const second = join(folder, 'second');
    const moved = join(folder, 'moved');
    projects.linkClone(a.id, first, {
      url: 'https://github.com/acme/game',
      defaultBranch: 'main',
    });
    projects.addFolder(a.id, second);
    const heard: unknown[] = [];
    projects.onChange(({ origin }) => heard.push(origin));
    const after = projects.moveFolder(a.id, first, moved, 'me');
    expect(after.folders.map((each) => each.path)).toEqual([moved, second]);
    expect(after.folders[0]?.cloned).toEqual({
      url: 'https://github.com/acme/game',
      defaultBranch: 'main',
    });
    expect(heard).toEqual(['me']);
    // Moving to where it is changes nothing and tells no one.
    projects.moveFolder(a.id, moved, moved, 'me');
    expect(heard).toEqual(['me']);
    expect(() => projects.moveFolder(a.id, moved, second)).toThrow(
      'links that folder already',
    );
    expect(() => projects.moveFolder(a.id, first, moved)).toThrow('not linked');
  });

  it('clones again over a missing link: the new folder takes its place, or the old link goes', () => {
    const a = projects.create('A');
    const gone = join(folder, 'gone');
    const fresh = join(folder, 'fresh');
    projects.linkClone(a.id, gone, { url: 'git@x:y/z', defaultBranch: 'main' });
    projects.addFolder(a.id, folder);
    const moved = projects.linkClone(
      a.id,
      fresh,
      { url: 'git@x:y/z', defaultBranch: 'trunk' },
      gone,
    );
    expect(moved.folders.map((each) => each.path)).toEqual([fresh, folder]);
    expect(moved.folders[0]?.cloned?.defaultBranch).toBe('trunk');
    // Just cloned there: it doesn't wait for the next check to stop saying missing.
    expect(moved.folders[0]?.missing).toBe(false);
    // The project links the new folder already: the missing link is dropped.
    const b = projects.create('B');
    projects.addFolder(b.id, gone);
    projects.addFolder(b.id, fresh);
    const dropped = projects.linkClone(
      b.id,
      fresh,
      { url: 'git@x:y/z', defaultBranch: null },
      gone,
    );
    expect(dropped.folders.map((each) => each.path)).toEqual([fresh]);
  });

  it('renames and changes icons, telling listeners only of real changes', () => {
    const a = projects.create('A');
    const heard: unknown[] = [];
    projects.onChange(({ origin }) => heard.push(origin));
    expect(projects.update(a.id, { name: 'A' }, 'me')).toMatchObject({
      name: 'A',
    });
    expect(heard).toEqual([]);
    expect(
      projects.update(a.id, { name: 'B', icon: '🚀' }, 'me'),
    ).toMatchObject({ name: 'B', icon: '🚀' });
    expect(heard).toEqual(['me']);
    expect(() => projects.update(crypto.randomUUID(), { name: 'X' })).toThrow(
      'Project not found',
    );
  });

  it('keeps an AI model per project until it is cleared', () => {
    const game = projects.create('Game');
    const site = projects.create('Website');
    expect(game.ai).toBeNull();
    const heard: unknown[] = [];
    projects.onChange(({ origin }) => heard.push(origin));
    const choice = { provider: 'local', model: 'qwen3:8b' } as const;
    expect(projects.update(game.id, { ai: choice }, 'me').ai).toEqual(choice);
    projects.update(site.id, {
      ai: { provider: 'claude', model: 'claude-opus-5-5' },
    });
    // Leaving it out or setting the same one changes nothing.
    projects.update(game.id, { name: 'Game' }, 'me');
    projects.update(game.id, { ai: { ...choice } }, 'me');
    expect(heard).toEqual(['me', undefined]);
    expect(projects.list().map((p) => p.ai?.model)).toEqual([
      'qwen3:8b',
      'claude-opus-5-5',
    ]);
    expect(projects.update(game.id, { ai: null }).ai).toBeNull();
    expect(projects.get(game.id).ai).toBeNull();
  });

  it('keeps what a project’s new runs begin with until it is cleared', () => {
    const game = projects.create('Game');
    const site = projects.create('Website');
    expect(game.runDefaults).toBeNull();
    const defaults = {
      harness: 'codex',
      model: null,
      permissionMode: 'plan',
      queue: true,
    } as const;
    expect(
      projects.update(game.id, { runDefaults: defaults }).runDefaults,
    ).toEqual(defaults);
    // Another project and a change to something else leave it alone.
    projects.update(game.id, { name: 'Game 2' });
    expect(projects.get(game.id).runDefaults).toEqual(defaults);
    expect(projects.get(site.id).runDefaults).toBeNull();
    expect(
      projects.update(game.id, { runDefaults: null }).runDefaults,
    ).toBeNull();
  });

  it('reads defaults a later version wrote that it can’t read as none', () => {
    const game = projects.create('Game');
    projects.update(game.id, {
      runDefaults: {
        harness: 'claude',
        model: null,
        permissionMode: 'ask',
        queue: false,
      },
    });
    expect(projects.get(game.id).runDefaults?.permissionMode).toBe('ask');
    (
      database.db.$client as {
        prepare(sql: string): { run(...a: unknown[]): void };
      }
    )
      .prepare('UPDATE projects SET run_defaults = ? WHERE id = ?')
      .run('{"harness":"someone-new"}', game.id);
    expect(projects.get(game.id).runDefaults).toBeNull();
  });

  it('reads a model of a provider it does not know as none', () => {
    const game = projects.create('Game');
    database.db.$client
      .prepare(
        "UPDATE projects SET ai_provider = 'retired', ai_model = 'm' WHERE id = ?",
      )
      .run(game.id);
    expect(projects.get(game.id).ai).toBeNull();
  });

  it('keeps a tile colour and a pin until they are changed back', () => {
    const { id } = projects.create('Game');
    expect(projects.get(id)).toMatchObject({ color: null, pinned: false });
    const heard: unknown[] = [];
    projects.onChange(() => heard.push('changed'));
    projects.update(id, { color: 'teal', pinned: true });
    expect(projects.get(id)).toMatchObject({ color: 'teal', pinned: true });
    projects.update(id, { color: 'teal', pinned: true });
    expect(heard).toHaveLength(1);
    projects.update(id, { color: null, pinned: false });
    expect(projects.get(id)).toMatchObject({ color: null, pinned: false });
  });

  it('keeps the sidebar tool bar order and tiles, each on its own', () => {
    const { id } = projects.create('Garden');
    expect(projects.get(id).sidebar).toEqual(DEFAULT_SIDEBAR);
    const before = projects.get(id).updatedAt;

    projects.update(id, { sidebar: { views: ['tasks', 'overview', 'tasks'] } });
    expect(projects.get(id).sidebar).toEqual({
      ...DEFAULT_SIDEBAR,
      views: ['tasks', 'overview'],
    });
    // Tiles alone leave the order as it was, and the order alone leaves tiles.
    projects.update(id, { sidebar: { tiles: true } });
    expect(projects.get(id).sidebar).toEqual({
      ...DEFAULT_SIDEBAR,
      views: ['tasks', 'overview'],
      tiles: true,
    });
    projects.update(id, { sidebar: { views: [] } });
    expect(projects.get(id).sidebar).toEqual({
      ...DEFAULT_SIDEBAR,
      tiles: true,
    });
    expect(projects.get(id).updatedAt >= before).toBe(true);
    expect(projects.list().find((p) => p.id === id)?.sidebar?.tiles).toBe(true);
  });

  it('keeps each project’s sidebar width apart from the rest, and takes it back to the usual', () => {
    const { id } = projects.create('Garden');
    const other = projects.create('Mill').id;
    expect(projects.get(id).sidebar?.width).toBeUndefined();
    projects.update(id, { sidebar: { width: 320 } });
    expect(projects.get(id).sidebar).toEqual({
      ...DEFAULT_SIDEBAR,
      width: 320,
    });
    expect(projects.get(other).sidebar?.width).toBeUndefined();
    // Other settings leave it be.
    projects.update(id, { sidebar: { tiles: true } });
    expect(projects.get(id).sidebar?.width).toBe(320);
    projects.update(id, { sidebar: { width: null } });
    expect(projects.get(id).sidebar?.width).toBeUndefined();
  });

  it('starts a new project from its kind and keeps the parts apart from the rest', () => {
    const { id } = projects.add({ name: 'Hollow', kind: 'software' });
    expect(sidebarParts(projects.get(id)).map((part) => part.type)).toEqual([
      'agents',
      'code',
      'favourites',
      'pages',
    ]);
    // A project made with no kind has what every project had.
    const plain = projects.create('Plain');
    expect(sidebarParts(projects.get(plain.id))).toEqual(DEFAULT_SIDEBAR.parts);
    // Hiding a part keeps its place, and the tool bar stays as it is.
    projects.update(id, { sidebar: { views: ['tasks'] } });
    const parts = sidebarParts(projects.get(id));
    projects.update(id, {
      sidebar: {
        parts: parts.map((p) => ({ ...p, hidden: p.type === 'code' })),
      },
    });
    const saved = projects.get(id).sidebar!;
    const savedParts = [...sidebarParts(projects.get(id))];
    expect(saved.views).toEqual(['tasks']);
    expect(savedParts.map((p) => [p.type, p.hidden])).toEqual([
      ['agents', false],
      ['code', true],
      ['favourites', false],
      ['pages', false],
    ]);
    // A repeated part is kept once.
    projects.update(id, {
      sidebar: { parts: [...savedParts, savedParts[0]!] },
    });
    expect(sidebarParts(projects.get(id))).toHaveLength(4);
  });

  it('reads parts a later version wrote one by one', () => {
    const { id } = projects.create('Later');
    database.db.$client
      .prepare('UPDATE projects SET sidebar_parts = ? WHERE id = ?')
      .run(
        JSON.stringify([
          { id: 'pages', type: 'pages', hidden: false },
          { id: 'hologram', type: 'hologram', hidden: false },
          { id: 'agents', type: 'agents', hidden: true },
        ]),
        id,
      );
    expect(sidebarParts(projects.get(id)).map((part) => part.id)).toEqual([
      'pages',
      'agents',
    ]);
    database.db.$client
      .prepare('UPDATE projects SET sidebar_parts = ? WHERE id = ?')
      .run('not json', id);
    expect(sidebarParts(projects.get(id))).toEqual([]);
  });

  it('reads a tile colour it does not know as the one from the name', () => {
    const { id } = projects.create('Game');
    database.db.$client
      .prepare('UPDATE projects SET color = ? WHERE id = ?')
      .run('chartreuse', id);
    expect(projects.get(id).color).toBeNull();
  });

  it('moves a project in the rail order and closes the gap', () => {
    const a = projects.create('A');
    projects.create('B');
    projects.create('C');
    const heard: unknown[] = [];
    projects.onChange(() => heard.push('changed'));
    const names = (list: { name: string }[]) => list.map((p) => p.name);
    expect(names(projects.move(a.id, 2))).toEqual(['B', 'C', 'A']);
    expect(projects.list().map((p) => p.position)).toEqual([0, 1, 2]);
    expect(names(projects.move(a.id, 0))).toEqual(['A', 'B', 'C']);
    // Past the end means last; where it already is changes nothing.
    expect(names(projects.move(a.id, 99))).toEqual(['B', 'C', 'A']);
    projects.move(a.id, 2);
    expect(heard).toHaveLength(3);
    expect(() => projects.move(crypto.randomUUID(), 0)).toThrow(ProjectError);
  });

  it('keeps top-level pages in order per project', () => {
    const a = projects.create('A');
    pages.create(null, 'loose 1');
    pages.create(null, 'A1', undefined, a.id);
    pages.create(null, 'loose 2');
    const a2 = pages.create(null, 'A2', undefined, a.id);
    expect(roots(null)).toEqual(['loose 1', 'loose 2']);
    expect(roots(a.id)).toEqual(['A1', 'A2']);
    // A page inside another takes its parent's project.
    const child = pages.create(a2.id, 'child', undefined, null);
    expect(child.projectId).toBe(a.id);
    expect(() =>
      pages.create(null, 'x', undefined, crypto.randomUUID()),
    ).toThrow('Project not found');
  });

  it('moves a page and everything inside it to another project', () => {
    const a = projects.create('A');
    const b = projects.create('B');
    pages.create(null, 'A1', undefined, a.id);
    const moving = pages.create(null, 'A2', undefined, a.id);
    const child = pages.create(moving.id, 'child');
    const grandchild = pages.create(child.id, 'grandchild');
    pages.create(null, 'B1', undefined, b.id);

    const changed = pages.move(moving.id, null, 0, undefined, b.id);
    expect(roots(a.id)).toEqual(['A1']);
    expect(roots(b.id)).toEqual(['A2', 'B1']);
    const byId = new Map(pages.list().map((p) => [p.id, p]));
    expect(byId.get(child.id)?.projectId).toBe(b.id);
    expect(byId.get(grandchild.id)?.projectId).toBe(b.id);
    // B1 keeps its place: A2 takes a position before it.
    expect(changed.map((p) => p.title).sort()).toEqual(
      ['A2', 'child', 'grandchild'].sort(),
    );

    // Nesting under a page brings that page's project.
    const loose = pages.create(null, 'loose');
    pages.move(loose.id, moving.id, 0);
    expect(pages.list().find((p) => p.id === loose.id)?.projectId).toBe(b.id);
    // Left out at the top level, the project stays.
    pages.move(loose.id, null, 5);
    expect(roots(b.id)).toEqual(['A2', 'B1', 'loose']);
  });

  it('leaves a project’s other pages alone on delete', () => {
    const a = projects.create('A');
    const first = pages.create(null, 'A1', undefined, a.id);
    const second = pages.create(null, 'A2', undefined, a.id);
    pages.create(null, 'loose');
    pages.delete(first.id);
    expect(roots(a.id)).toEqual(['A2']);
    expect(pages.list().find((p) => p.id === second.id)?.position).toBe(
      second.position,
    );
    expect(roots(null)).toEqual(['loose']);
  });

  it('gives tasks a project that their subtasks share', () => {
    const a = projects.create('A');
    const b = projects.create('B');
    const epic = tasks.create('epic', 'todo', undefined, {
      kind: 'epic',
      projectId: a.id,
    });
    const task = tasks.create('task', 'todo', undefined, {
      parentId: epic.id,
      projectId: b.id,
    });
    expect(task.projectId).toBe(a.id);
    const sub = tasks.create('sub', 'todo', undefined, { parentId: task.id });
    expect(sub.projectId).toBe(a.id);

    // Moving the epic takes everything inside along.
    tasks.setFields(epic.id, { projectId: b.id });
    expect(tasks.list().map((t) => t.projectId)).toEqual([b.id, b.id, b.id]);

    // Moving a task alone takes it out of its epic in the other project.
    const moved = tasks.setFields(task.id, { projectId: a.id });
    expect(moved).toMatchObject({ projectId: a.id, parentId: null });
    expect(tasks.get(sub.id).projectId).toBe(a.id);

    // A new parent brings its project.
    const moved2 = tasks.setFields(task.id, { parentId: epic.id });
    expect(moved2).toMatchObject({ projectId: b.id, parentId: epic.id });
    expect(tasks.get(sub.id).projectId).toBe(b.id);

    expect(() =>
      tasks.setFields(task.id, { projectId: crypto.randomUUID() }),
    ).toThrow('Project not found');
  });

  it('deletes a project but keeps its pages and tasks, in no project', () => {
    const a = projects.create('A', '', [folder]);
    const b = projects.create('B');
    const c = projects.create('C');
    pages.create(null, 'loose');
    const a1 = pages.create(null, 'A1', undefined, a.id);
    pages.create(a1.id, 'A1 child');
    pages.create(null, 'A2', undefined, a.id);
    tasks.create('A task', 'todo', undefined, { projectId: a.id });

    const pageEvents: unknown[] = [];
    const taskEvents: unknown[] = [];
    pages.onChange((change) => pageEvents.push(change.kind));
    tasks.onChange((change) => taskEvents.push(change.kind));
    projects.delete(a.id, 'me');

    expect(projects.list().map((p) => [p.name, p.position])).toEqual([
      ['B', 0],
      ['C', 1],
    ]);
    expect(roots(null)).toEqual(['loose', 'A1', 'A2']);
    expect(pages.list().every((p) => p.projectId === null)).toBe(true);
    expect(tasks.list()[0]?.projectId).toBeNull();
    expect(pageEvents).toEqual(['tree']);
    expect(taskEvents).toEqual(['list']);
    expect(() => projects.delete(a.id)).toThrow('Project not found');
    void b;
    void c;
  });

  it('creates pages from templates in a project, with their tasks', () => {
    const a = projects.create('A');
    const templates = new TemplateService(database.db, pages, tasks);
    const { page, tasksCreated } = templates.create(
      { kind: 'starter', id: 'game-design-doc' },
      null,
      undefined,
      { projectId: a.id },
    );
    expect(page.projectId).toBe(a.id);
    expect(tasksCreated).toBeGreaterThan(0);
    expect(tasks.list().every((t) => t.projectId === a.id)).toBe(true);
  });
});

describe('isInside', () => {
  it('matches the folder itself and anything under it, not a neighbour', () => {
    expect(isInside('/games/orbit', '/games/orbit', false, '/')).toBe(true);
    expect(isInside('/games/orbit/src/a.ts', '/games/orbit', false, '/')).toBe(
      true,
    );
    expect(isInside('/games/orbital', '/games/orbit', false, '/')).toBe(false);
    expect(isInside('/games', '/games/orbit', false, '/')).toBe(false);
    expect(isInside('/anything', '/', false, '/')).toBe(true);
  });

  it('ignores case where the file system does', () => {
    expect(
      isInside('C:\\Games\\Orbit\\src', 'c:\\games\\orbit', true, '\\'),
    ).toBe(true);
    expect(isInside('C:\\Games\\Orbit', 'C:\\', true, '\\')).toBe(true);
    expect(isInside('/Games/Orbit', '/games/orbit', false, '/')).toBe(false);
    expect(
      isInside('\\\\server\\share\\games', '\\\\server\\share\\', true, '\\'),
    ).toBe(true);
    // The same accented name, composed and decomposed.
    expect(
      isInside('/games/caf\u00e9/src', '/games/cafe\u0301', false, '/'),
    ).toBe(true);
  });
});

describe('ProjectStore.forFolder', () => {
  it('finds the project whose linked folder holds a path, the deepest first', () => {
    const outer = projects.create('Studio', '', [folder]);
    const inner = projects.create('Orbit', '', [join(folder, 'orbit')]);
    projects.create('Other', '', [join(folder, 'orbital')]);

    expect(projects.forFolder(join(folder, 'orbit', 'src'))[0]?.id).toBe(
      inner.id,
    );
    expect(projects.forFolder(join(folder, 'orbit'))[0]?.id).toBe(inner.id);
    expect(projects.forFolder(join(folder, 'notes'))[0]?.id).toBe(outer.id);
    expect(
      projects.forFolder(`${join(folder, 'orbit', 'src', '..')}/`)[0]?.id,
    ).toBe(inner.id);
    expect(projects.forFolder('/nowhere-at-all')).toEqual([]);
    expect(() => projects.forFolder('relative/path')).toThrow(ProjectError);
  });

  it('returns every project that links the same folder, in switcher order', () => {
    const a = projects.create('A', '', [join(folder, 'shared')]);
    const b = projects.create('B', '', [join(folder, 'shared')]);
    projects.create('Outer', '', [folder]);
    expect(
      projects.forFolder(join(folder, 'shared', 'src')).map((p) => p.id),
    ).toEqual([a.id, b.id]);
  });
});
