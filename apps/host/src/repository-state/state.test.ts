import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../db/index.ts';
import { openWorkspace, type Workspace } from '../workspace.ts';
import { startPointFor } from './branch-start.ts';
import { repositoryStateFeature } from './rpc.ts';

describe('a repository’s state', () => {
  let scratch: string;
  let database: OpenedDatabase;
  let workspace: Workspace;
  let heard: unknown[];

  const git = (cwd: string, ...args: string[]): string =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Thomas',
        GIT_AUTHOR_EMAIL: 'thomas@example.com',
        GIT_COMMITTER_NAME: 'Thomas',
        GIT_COMMITTER_EMAIL: 'thomas@example.com',
      },
    }).trim();

  const feature = () =>
    repositoryStateFeature({
      workspace,
      db: database.db,
      dataFolder: undefined,
      tracker: { begin: () => () => {} } as never,
      clients: { broadcast: (event) => heard.push(event) },
    });
  const call = <M extends keyof ReturnType<typeof feature>['handlers']>(
    method: M,
    params: Parameters<ReturnType<typeof feature>['handlers'][M]>[0],
  ) =>
    (
      feature().handlers[method] as (
        params: unknown,
        connection: never,
      ) => Promise<never>
    )(params, undefined as never) as ReturnType<
      ReturnType<typeof feature>['handlers'][M]
    >;

  beforeAll(() => {
    scratch = realpathSync(mkdtempSync(join(tmpdir(), 'ariadne-repo-state-')));
    database = openDatabase(':memory:');
    workspace = openWorkspace(database.db, {});
  });
  afterAll(() => {
    database.close();
    rmSync(scratch, { recursive: true, force: true });
  });

  /** A repository `up` on main, and `game`, a clone of it. */
  function cloned(name: string): { up: string; game: string } {
    const up = join(scratch, `${name}-up`);
    mkdirSync(up);
    git(up, 'init', '-q', '-b', 'main');
    git(up, 'commit', '--allow-empty', '-q', '-m', 'Start');
    const game = join(scratch, name);
    git(scratch, 'clone', '-q', up, game);
    return { up, game };
  }

  it('says the branch, the default branch, changes, and what a fetch brings', async () => {
    heard = [];
    const { up, game } = cloned('game');
    const project = workspace.projects.create('Game', '', [game]);

    const first = (await call('repositories.state', { projectId: project.id }))
      .repositories[0]!;
    expect(first).toMatchObject({
      root: game,
      name: 'game',
      branch: 'main',
      defaultBranch: 'main',
      comparedWith: 'origin/main',
      ahead: 0,
      behind: 0,
      changes: 0,
      remote: true,
      branchStart: 'default',
    });

    // Not committed: a new file and an edit count, and a local commit is ahead.
    writeFileSync(join(game, 'notes.md'), 'a');
    git(game, 'checkout', '-q', '-b', 'feature/x');
    git(game, 'commit', '--allow-empty', '-q', '-m', 'Local');
    const feature = (
      await call('repositories.state', { projectId: project.id })
    ).repositories[0]!;
    expect(feature).toMatchObject({
      branch: 'feature/x',
      defaultBranch: 'main',
      comparedWith: 'origin/main',
      ahead: 1,
      behind: 0,
      changes: 1,
    });

    // The remote moves on; only a fetch tells.
    git(up, 'commit', '--allow-empty', '-q', '-m', 'Upstream');
    const before = await call('repositories.state', { projectId: project.id });
    expect(before.repositories[0]!.behind).toBe(0);
    const after = await call('repositories.fetch', {
      projectId: project.id,
      root: game,
    });
    expect(after.repositories[0]).toMatchObject({ ahead: 1, behind: 1 });
    expect(after.repositories[0]!.fetchedAt).not.toBeNull();
    expect(heard).toContainEqual({
      type: 'event',
      event: 'repositories.state',
      data: { projectId: project.id },
    });
  });

  it('leaves out folders that are gone or not repositories, and refuses a repository it does not link', async () => {
    const plain = join(scratch, 'plain');
    mkdirSync(plain);
    const project = workspace.projects.create('Mixed', '', [
      plain,
      join(scratch, 'gone'),
    ]);
    const answer = await call('repositories.state', { projectId: project.id });
    expect(answer).toMatchObject({ repositories: [], git: true });
    await expect(
      call('repositories.fetch', { projectId: project.id, root: plain }),
    ).rejects.toThrow('not linked');
  });

  it('keeps where new branches start, per repository', async () => {
    const { game } = cloned('start');
    const project = workspace.projects.create('Start', '', [game]);
    const set = await call('repositories.setBranchStart', {
      projectId: project.id,
      root: game,
      start: 'current',
    });
    expect(set.repositories[0]!.branchStart).toBe('current');
    const back = await call('repositories.setBranchStart', {
      projectId: project.id,
      root: game,
      start: 'default',
    });
    expect(back.repositories[0]!.branchStart).toBe('default');
  });

  describe('where a branch starts', () => {
    it('is the default branch, not the one left checked out', async () => {
      const { up, game } = cloned('base');
      git(game, 'checkout', '-q', '-b', 'old-work');
      git(game, 'commit', '--allow-empty', '-q', '-m', 'Old work');
      const repository = {
        root: game,
        head: git(game, 'rev-parse', 'HEAD'),
        branch: 'old-work',
      };
      const main = git(game, 'rev-parse', 'main');
      expect(await startPointFor('default', repository)).toEqual({
        commit: main,
        branch: 'main',
      });
      expect(await startPointFor('current', repository)).toEqual({
        commit: repository.head,
        branch: 'old-work',
      });

      // The remote's copy is newer than the local branch once fetched.
      git(up, 'commit', '--allow-empty', '-q', '-m', 'Upstream');
      git(game, 'fetch', '-q');
      const remote = git(game, 'rev-parse', 'origin/main');
      expect(remote).not.toBe(main);
      expect((await startPointFor('default', repository)).commit).toBe(remote);

      // A local default branch with commits not pushed yet is kept.
      git(game, 'checkout', '-q', 'main');
      git(game, 'merge', '-q', '--ff-only', 'origin/main');
      git(game, 'commit', '--allow-empty', '-q', '-m', 'Not pushed');
      const ahead = git(game, 'rev-parse', 'main');
      expect(
        (
          await startPointFor('default', {
            root: game,
            head: ahead,
            branch: 'main',
          })
        ).commit,
      ).toBe(ahead);
    });

    it('is the checked-out commit when the repository names no default branch', async () => {
      const lone = join(scratch, 'lone');
      mkdirSync(lone);
      git(lone, 'init', '-q', '-b', 'trunk');
      git(lone, 'commit', '--allow-empty', '-q', '-m', 'Start');
      const head = git(lone, 'rev-parse', 'HEAD');
      expect(
        await startPointFor('default', {
          root: lone,
          head,
          branch: 'trunk',
        }),
      ).toEqual({ commit: head, branch: 'trunk' });
    });
  });
});
