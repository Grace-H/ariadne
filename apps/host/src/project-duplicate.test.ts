import {
  mkdtempSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PAGE_CONTENT_FIELD } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from './db/index.ts';
import type { HostContext } from './host-feature.ts';
import { editPage, paragraph } from './page-edit.ts';
import { copyName } from './project-duplicate.ts';
import { projectFeature } from './project-rpc.ts';
import type { WorkingCopies } from './runs/working-copies.ts';
import { storedMarkdown } from './stored-markdown.ts';
import { openWorkspace, type Workspace } from './workspace.ts';

let database: OpenedDatabase;
let workspace: Workspace;

beforeEach(() => {
  database = openDatabase(':memory:');
  workspace = openWorkspace(database.db, {});
});
afterEach(() => database.close());

function feature() {
  return projectFeature(
    { workspace, clients: { broadcast: () => {} } } as unknown as HostContext,
    { removeProject: () => Promise.resolve() } as unknown as WorkingCopies,
  ).handlers;
}

const asClient = {} as never;

/** Makes `source` say something in its Instructions. */
function writeInstructions(projectId: string, text: string): void {
  const page = workspace.instructions.open(projectId);
  editPage(workspace.pages, page.id, (doc) => {
    doc.getXmlFragment(PAGE_CONTENT_FIELD).push([paragraph(text)]);
  });
}

describe('copyName', () => {
  it('adds copy and keeps the name within its limit', () => {
    expect(copyName('Game')).toBe('Game copy');
    expect(copyName('x'.repeat(100))).toHaveLength(100);
    expect(copyName('x'.repeat(100)).endsWith(' copy')).toBe(true);
  });
});

describe('Duplicate project', () => {
  it('copies how the project works, not what is in it', async () => {
    const { projects, pages, instructions } = workspace;
    const source = projects.add({ name: 'Game', icon: '🎮', folders: [] });
    projects.update(source.id, {
      ai: { provider: 'claude', model: 'opus' },
      cloudRuns: true,
      sidebar: {
        views: ['tasks'],
        tiles: true,
        parts: [{ id: 'a', type: 'pages', hidden: false } as never],
      },
    } as never);
    writeInstructions(source.id, 'Always run the tests.');
    pages.create(null, 'Design', undefined, source.id);

    const copy = await feature()['projects.duplicate'](
      { id: source.id },
      asClient,
    );

    expect(copy).toMatchObject({
      name: 'Game copy',
      icon: '🎮',
      cloudRuns: true,
      ai: { provider: 'claude', model: 'opus' },
      folders: [],
    });
    expect(copy.id).not.toBe(source.id);
    expect(copy.sidebar?.tiles).toBe(true);
    const page = instructions.page(copy.id)!;
    expect(storedMarkdown(pages.load(page.id), workspace)).toContain(
      'Always run the tests.',
    );
    // Its own page, and nothing else came along.
    expect(page.id).not.toBe(instructions.page(source.id)!.id);
    expect(
      pages
        .list()
        .filter((each) => each.projectId === copy.id)
        .map((each) => each.title),
    ).toEqual(['Instructions']);
  });

  it('takes the name it is given and makes no Instructions page when there are none', async () => {
    const source = workspace.projects.add({ name: 'Game', folders: [] });
    const copy = await feature()['projects.duplicate'](
      { id: source.id, name: 'Sequel' },
      asClient,
    );
    expect(copy.name).toBe('Sequel');
    expect(workspace.instructions.page(copy.id)).toBeUndefined();
  });
});

describe('New project with a start', () => {
  it('works as the identity and starts its Instructions from another project', async () => {
    const source = workspace.projects.add({ name: 'Game', folders: [] });
    writeInstructions(source.id, 'Be brief.');
    const made = await feature()['projects.create'](
      {
        name: 'Book',
        icon: '',
        folders: [],
        instructionsFrom: source.id,
      },
      asClient,
    );
    expect(
      storedMarkdown(
        workspace.pages.load(workspace.instructions.page(made.id)!.id),
        workspace,
      ),
    ).toContain('Be brief.');
  });

  it('refuses a project to copy from that is gone, and makes nothing', async () => {
    const before = workspace.projects.list().length;
    await expect(
      Promise.resolve().then(() =>
        feature()['projects.create'](
          {
            name: 'Book',
            icon: '',
            folders: [],
            instructionsFrom: '00000000-0000-4000-8000-000000000000',
          },
          asClient,
        ),
      ),
    ).rejects.toThrow();
    expect(workspace.projects.list()).toHaveLength(before);
  });
});

describe('A project that fails halfway', () => {
  it('is not left behind when the identity is gone', async () => {
    const before = workspace.projects.list().length;
    await expect(
      Promise.resolve().then(() =>
        feature()['projects.create'](
          {
            name: 'Book',
            icon: '',
            folders: [],
            identityId: '00000000-0000-4000-8000-0000000000aa',
          },
          asClient,
        ),
      ),
    ).rejects.toThrow();
    expect(workspace.projects.list()).toHaveLength(before);
  });

  it('refuses to copy instructions from a project that has none', async () => {
    const source = workspace.projects.add({ name: 'Game', folders: [] });
    const before = workspace.projects.list().length;
    await expect(
      Promise.resolve().then(() =>
        feature()['projects.create'](
          { name: 'Book', icon: '', folders: [], instructionsFrom: source.id },
          asClient,
        ),
      ),
    ).rejects.toThrow('Game has no instructions to copy');
    expect(workspace.projects.list()).toHaveLength(before);
  });
});

describe('Deleting a project', () => {
  it('leaves the shared folder unless asked, and then removes it only while empty', async () => {
    const root = mkdtempSync(join(tmpdir(), 'shared-'));
    try {
      const keep = workspace.projects.add({ name: 'Keep', folders: [] });
      const gone = workspace.projects.add({ name: 'Gone', folders: [] });
      const full = workspace.projects.add({ name: 'Full', folders: [] });
      const folders = {
        keep: join(root, 'keep'),
        gone: join(root, 'gone'),
        full: join(root, 'full'),
      };
      for (const path of Object.values(folders)) mkdirSync(path);
      writeFileSync(join(folders.full, 'notes.txt'), 'x');
      await workspace.sharedFolders.set(keep.id, folders.keep);
      await workspace.sharedFolders.set(gone.id, folders.gone);
      await workspace.sharedFolders.set(full.id, folders.full);

      const { 'projects.delete': remove } = feature();
      await remove({ id: keep.id }, asClient);
      await remove({ id: gone.id, removeSharedFolder: true }, asClient);
      await remove({ id: full.id, removeSharedFolder: true }, asClient);

      expect(existsSync(folders.keep)).toBe(true);
      expect(existsSync(folders.gone)).toBe(false);
      // Never a file the user still has.
      expect(existsSync(join(folders.full, 'notes.txt'))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
