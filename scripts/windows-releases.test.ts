import { expect, it } from 'vitest';
import { listReleases, releasePlan } from './windows-releases.mjs';

function plan(tags: string[], build: number) {
  return releasePlan(
    tags.map((tag_name) => ({ tag_name })),
    build,
  );
}

it('leaves retained builds untouched and never republishes a pruned build', () => {
  for (const tags of [
    ['build-3', 'build-2', 'build-1'],
    ['build-3', 'build-1'],
    ['build-5', 'build-4', 'build-3'],
  ]) {
    expect(plan(tags, 2)).toMatchObject({ action: 'skip', prune: [] });
  }
});

it('checks later pages for newer builds before publishing', () => {
  const pages = new Map([
    [
      'releases?per_page=100&page=1',
      Array.from({ length: 100 }, () => ({ tag_name: 'other' })),
    ],
    ['releases?per_page=100&page=2', [{ tag_name: 'build-3' }]],
  ]);
  const releases = listReleases((path: string) => pages.get(path));
  expect(releasePlan(releases, 2).action).toBe('skip');
});

it('compares with the greatest lower build whether or not this build still exists', () => {
  for (const current of [[], ['build-2']]) {
    expect(plan(['build-3', ...current, 'build-1'], 2).since).toBe('build-1');
  }
  expect(plan(['build-3', 'build-2'], 2).since).toBe('v0-archive');
});

it('replaces only the files on a rerun of the latest build', () => {
  expect(plan(['build-1', 'build-2'], 2).action).toBe('upload');
});

it('keeps 5, 4 and 3 even when 3 was rerun last', () => {
  expect(
    plan(['build-3', 'build-5', 'build-4', 'build-2', 'build-1'], 5).prune,
  ).toEqual(['build-2', 'build-1']);
});

it('counts a new release numerically and leaves unrelated tags alone', () => {
  expect(
    plan(['build-8', 'build-preview', 'v0-archive', 'build-9', 'build-7'], 10),
  ).toEqual({
    action: 'create',
    since: 'build-9',
    prune: ['build-7'],
  });
});

it('stops after a full last page when the next page is empty', () => {
  const asked: string[] = [];
  const releases = listReleases((path: string) => {
    asked.push(path);
    return path.endsWith('page=1')
      ? Array.from({ length: 100 }, () => ({ tag_name: 'other' }))
      : [];
  });
  expect(releases).toHaveLength(100);
  expect(asked).toEqual([
    'releases?per_page=100&page=1',
    'releases?per_page=100&page=2',
  ]);
});
