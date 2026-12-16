import type { RepositoryState } from '@ariadne/contracts';

/** A repository's state for tests, with `fields` changed. */
export const state = (
  fields: Partial<RepositoryState> = {},
): RepositoryState => ({
  root: '/code/game',
  folders: ['/code/game'],
  name: 'game',
  branch: 'feature/x',
  defaultBranch: 'main',
  comparedWith: 'origin/main',
  ahead: 0,
  behind: 0,
  changes: 0,
  remote: true,
  fetchedAt: null,
  branchStart: 'default',
  setup: { command: null, suggested: null, copy: [], candidates: [] },
  ...fields,
});
