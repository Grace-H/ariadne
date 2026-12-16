import { DEFAULT_LIMITS } from '@ariadne/contracts';
import { NO_GIT, type Identity, type Project } from '@ariadne/contracts';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../db/index.ts';
import { RpcError } from '../rpc.ts';
import { RepositoryCloner } from './cloner.ts';
import { CloneLedger } from './ledger.ts';

const PROJECT_ID = '00000000-0000-4000-8000-00000000c201';
const IDENTITY: Identity = {
  id: '00000000-0000-4000-8000-00000000c2d1',
  name: 'Work',
  connections: {} as Identity['connections'],
  git: NO_GIT,
  browserProfile: null,
  limits: DEFAULT_LIMITS,
};
/** A clone id, as the contract wants. */
const id = (n: number): string =>
  `00000000-0000-4000-8000-00000000c30${String(n)}`;
const dir = mkdtempSync(join(tmpdir(), 'ariadne-clone-restart-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

/** A host's worth of cloner over one workspace; `restart` makes the next one. */
function host({ projectKnown = true }: { projectKnown?: boolean } = {}) {
  const database = openDatabase(':memory:');
  const linked: string[] = [];
  const project = {
    id: PROJECT_ID,
    identityId: IDENTITY.id,
    archivedAt: null,
    folders: [],
  } as unknown as Project;
  const make = () =>
    new RepositoryCloner({
      ledger: new CloneLedger(database.db),
      projects: {
        get: () => {
          if (!projectKnown) throw new RpcError('bad_request', 'Not found');
          return project;
        },
        linkClone: (_id, path) => {
          linked.push(path);
          return project;
        },
      },
      identities: {
        resolve: () => IDENTITY,
        setup: () => ({ identities: [IDENTITY], defaultId: IDENTITY.id }),
      },
      gitEnvOf: () => ({}),
      changed: () => {},
      begin: () => () => {},
      codeFolder: dir,
      progressEveryMs: 0,
    });
  return { database, linked, ledger: new CloneLedger(database.db), make };
}

/** A clone kept in the workspace as a crash left it. */
function crashed(
  h: ReturnType<typeof host>,
  cloneId: string,
  staging: string | null,
  { setup = false }: { setup?: boolean } = {},
): string {
  const folder = join(dir, `repo-${cloneId}`);
  h.ledger.save({
    clone: {
      id: cloneId,
      projectId: PROJECT_ID,
      url: 'https://example.test/team/game.git',
      name: 'game',
      folder,
      replaces: null,
      identityName: 'Work',
      identityId: IDENTITY.id,
      state: 'cloning',
      phase: 'receiving',
      percent: 40,
      detail: '',
      defaultBranch: null,
      problem: null,
      warning: null,
      startedAt: new Date().toISOString(),
      endedAt: null,
    },
    staging,
    setup,
  });
  return folder;
}

/** A staging folder with half a repository in it. */
function halfDone(name: string): string {
  const staging = join(dir, `.${name}-ab12cd34.ariadne-clone`);
  mkdirSync(join(staging, '.git'), { recursive: true });
  writeFileSync(join(staging, 'big.bin'), 'half');
  return staging;
}

describe('clones a restart cut short (#1202)', () => {
  it('removes the half-done folder and shows the clone as interrupted', async () => {
    const h = host();
    const staging = halfDone('one');
    const folder = crashed(h, id(1), staging);
    const cloner = h.make();
    await cloner.recover();
    expect(existsSync(staging)).toBe(false);
    expect(existsSync(folder)).toBe(false);
    expect(h.linked).toEqual([]);
    expect(cloner.list()).toMatchObject([
      {
        id: id(1),
        state: 'failed',
        problem: { kind: 'interrupted' },
      },
    ]);
    expect(cloner.list()[0]?.problem?.message).toMatch(/Ariadne stopped/);
    // It stays for the next start too, until dismissed.
    expect(h.ledger.load()).toHaveLength(1);
    const again = h.make();
    await again.recover();
    expect(again.list().map((clone) => clone.id)).toEqual([id(1)]);
    again.dismiss(id(1));
    expect(h.ledger.load()).toEqual([]);
    h.database.close();
  });

  it('links a clone that had moved in and calls it done, with a note about its setup', async () => {
    const h = host();
    const folder = crashed(h, id(2), null, { setup: true });
    mkdirSync(folder);
    const cloner = h.make();
    await cloner.recover();
    expect(h.linked).toEqual([folder]);
    expect(cloner.list()).toMatchObject([{ id: id(2), state: 'done' }]);
    expect(cloner.list()[0]?.warning).toMatch(/before game was set up/);
    expect(h.ledger.load()).toEqual([]);
    h.database.close();
  });

  it('links a clone that was moved in just before the stop, instead of calling it interrupted', async () => {
    const h = host();
    const staging = join(dir, '.moved-ab12cd34.ariadne-clone');
    const folder = crashed(h, id(5), staging);
    // The staging folder is gone: the rename went through.
    mkdirSync(join(folder, '.git'), { recursive: true });
    h.ledger.remove(id(5));
    crashed(h, id(5), join(dirname(folder), '.moved-ab12cd34.ariadne-clone'));
    const cloner = h.make();
    await cloner.recover();
    expect(h.linked).toEqual([folder]);
    expect(cloner.list()).toMatchObject([{ id: id(5), state: 'done' }]);
    h.database.close();
  });

  it('does not link a folder that is not there', async () => {
    const h = host();
    crashed(h, id(6), null);
    const cloner = h.make();
    await cloner.recover();
    expect(h.linked).toEqual([]);
    expect(cloner.list()[0]?.problem?.kind).toBe('interrupted');
    h.database.close();
  });

  it('removes only folders a clone makes, whatever the record says', async () => {
    const h = host();
    const precious = join(dir, 'precious');
    mkdirSync(precious);
    writeFileSync(join(precious, 'notes.md'), 'mine');
    crashed(h, id(3), precious);
    const cloner = h.make();
    await cloner.recover();
    expect(existsSync(join(precious, 'notes.md'))).toBe(true);
    expect(cloner.list()[0]?.state).toBe('failed');
    h.database.close();
  });

  it('cleans up for a project that is gone, and lists nothing', async () => {
    const h = host({ projectKnown: false });
    const staging = halfDone('gone');
    crashed(h, id(4), staging);
    const cloner = h.make();
    await cloner.recover();
    expect(existsSync(staging)).toBe(false);
    expect(cloner.list()).toEqual([]);
    expect(h.ledger.load()).toEqual([]);
    h.database.close();
  });

  it('drops a record it can’t read', () => {
    const h = host();
    h.database.db.$client
      .prepare(`INSERT INTO repository_clones (id, record) VALUES ('x', '{')`)
      .run();
    expect(h.ledger.load()).toEqual([]);
    expect(
      h.database.db.$client.prepare('SELECT 1 FROM repository_clones').all(),
    ).toEqual([]);
    h.database.close();
  });

  const itWithStandIn = it.skipIf(process.platform === 'win32');

  itWithStandIn(
    'keeps a clone that the host stopped under way, and cleans it up on the next start',
    async () => {
      // A `git` that never finishes, so the clone is under way at close.
      const bin = mkdtempSync(join(dir, 'bin-'));
      writeFileSync(join(bin, 'git'), '#!/bin/sh\nexec sleep 30\n');
      chmodSync(join(bin, 'git'), 0o755);
      vi.stubEnv('PATH', `${bin}${delimiter}${process.env['PATH'] ?? ''}`);
      const h = host();
      const first = h.make();
      const folder = join(dir, 'closing');
      const started = await first.start(
        PROJECT_ID,
        'https://example.test/team/game.git',
        folder,
      );
      expect(h.ledger.load()).toMatchObject([
        { clone: { id: started.id, state: 'cloning' } },
      ]);
      await first.close();
      expect(first.list()).toMatchObject([
        { state: 'failed', problem: { kind: 'interrupted' } },
      ]);
      expect(h.ledger.load()).toMatchObject([
        { clone: { state: 'failed' }, staging: null },
      ]);
      expect(existsSync(folder)).toBe(false);
      const next = h.make();
      await next.recover();
      expect(next.list()).toMatchObject([
        { id: started.id, state: 'failed', problem: { kind: 'interrupted' } },
      ]);
      h.database.close();
    },
  );

  itWithStandIn('forgets a clone the user cancelled', async () => {
    const bin = mkdtempSync(join(dir, 'bin-'));
    writeFileSync(join(bin, 'git'), '#!/bin/sh\nexec sleep 30\n');
    chmodSync(join(bin, 'git'), 0o755);
    vi.stubEnv('PATH', `${bin}${delimiter}${process.env['PATH'] ?? ''}`);
    const h = host();
    const cloner = h.make();
    const started = await cloner.start(
      PROJECT_ID,
      'https://example.test/team/game.git',
      join(dir, 'cancelled'),
    );
    expect(h.ledger.load()).toHaveLength(1);
    await cloner.cancel(started.id);
    expect(h.ledger.load()).toEqual([]);
    await cloner.close();
    h.database.close();
  });
});
