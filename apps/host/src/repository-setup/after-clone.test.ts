import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { openWorkspace, type Workspace } from '../workspace.ts';
import { setUpClone } from './after-clone.ts';
import { SetupRuns } from './setup-runs.ts';
import { setupOf, setSetup } from './store.ts';

describe('setting up a clone', () => {
  let scratch: string;
  let database: OpenedDatabase;
  let workspace: Workspace;
  const told: string[] = [];
  const runs = new SetupRuns(() => () => {});
  const options = () => ({
    db: database.db,
    runs,
    changed: (id: string) => told.push(id),
  });
  const signal = new AbortController().signal;

  beforeAll(() => {
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'ariadne-after-clone-')));
    database = openDatabase(':memory:');
    workspace = openWorkspace(database.db, {});
  });
  afterAll(() => {
    database.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  function repository(name: string, files: Record<string, string>): string {
    const root = join(scratch, name);
    execFileSync('mkdir', [root]);
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args],
        { cwd: root },
      );
    git('init', '-q', '-b', 'main');
    for (const [path, text] of Object.entries(files))
      writeFileSync(join(root, path), text);
    git('add', '.');
    git('commit', '-q', '-m', 'Start');
    return root;
  }

  it('does nothing for a repository with neither a command nor a lock file', async () => {
    const root = repository('plain', { 'a.txt': 'x' });
    const project = workspace.projects.create('Plain', '', [root]);
    expect(
      await setUpClone(
        options(),
        { projectId: project.id, folder: root },
        signal,
      ),
    ).toBeNull();
    expect(setupOf(database.db, project.id, root)).toEqual({
      command: null,
      copy: [],
    });
  });

  it('runs the project’s own command and keeps it', async () => {
    const root = repository('own', { 'pnpm-lock.yaml': '' });
    const project = workspace.projects.create('Own', '', [root]);
    setSetup(database.db, project.id, root, {
      command: `node -e "require('fs').writeFileSync('own.txt','x')"`,
      copy: ['.env'],
    });
    expect(
      await setUpClone(
        options(),
        { projectId: project.id, folder: root },
        signal,
      ),
    ).toBeNull();
    expect(readFileSync(join(root, 'own.txt'), 'utf8')).toBe('x');
    expect(setupOf(database.db, project.id, root).copy).toEqual(['.env']);
  });

  it('keeps the command a lock file suggests, even when it fails, with a warning that says what to do', async () => {
    const root = repository('lock', { 'pnpm-lock.yaml': '' });
    const project = workspace.projects.create('Lock', '', [root]);
    told.length = 0;
    // `pnpm` may be missing or fail on an empty lock file: either is a failure.
    const warning = await setUpClone(
      options(),
      { projectId: project.id, folder: root },
      signal,
    );
    expect(setupOf(database.db, project.id, root).command).toBe(
      'pnpm install --frozen-lockfile',
    );
    // Once for the command it keeps, once for how it ended.
    expect(told).toEqual([project.id, project.id]);
    if (warning !== null) {
      expect(warning).toContain('Settings › Projects › Repositories');
      expect(warning).toContain('pnpm install --frozen-lockfile');
    }
  });

  it('answers a warning with the end of the output when the command fails', async () => {
    const root = repository('fails', { 'a.txt': 'x' });
    const project = workspace.projects.create('Fails', '', [root]);
    setSetup(database.db, project.id, root, {
      command: `node -e "console.error('registry down');process.exit(1)"`,
      copy: [],
    });
    const warning = await setUpClone(
      options(),
      { projectId: project.id, folder: root },
      signal,
    );
    expect(warning).toContain('registry down');
  });
});
