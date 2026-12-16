import type { RepositoryState } from '@ariadne/contracts';

import { plural } from '../plural.ts';

/** `On main`, or `No branch checked out` for a detached HEAD. */
export function branchText(state: RepositoryState): string {
  return state.branch === null ? 'No branch checked out' : `On ${state.branch}`;
}

/** `Default branch main`, or that none is known. */
export function defaultBranchText(state: RepositoryState): string {
  return state.defaultBranch === null
    ? 'No default branch known'
    : `Default branch ${state.defaultBranch}`;
}

/**
 * How far the checked-out branch is from the remote: `Up to date with
 * origin/main`, `2 behind, 1 ahead of origin/main`, or why there is nothing
 * to compare.
 */
export function syncText(state: RepositoryState): string {
  if (!state.remote) return 'No remote: nothing to fetch from';
  if (state.comparedWith === null)
    return state.branch === null
      ? 'Not on a branch: nothing to compare with the remote'
      : `${state.branch} has no upstream yet`;
  if (state.ahead === 0 && state.behind === 0)
    return `Up to date with ${state.comparedWith}`;
  const parts = [
    ...(state.behind > 0
      ? [`${state.behind.toLocaleString('en')} behind`]
      : []),
    ...(state.ahead > 0 ? [`${state.ahead.toLocaleString('en')} ahead`] : []),
  ];
  return `${parts.join(', ')} of ${state.comparedWith}`;
}

/** `No uncommitted changes`, or how many files have some. */
export function changesText(state: RepositoryState): string {
  return state.changes === 0
    ? 'No uncommitted changes'
    : `${plural(state.changes, 'file')} with uncommitted changes`;
}

/** `Fetched 5 minutes ago`, or `Not fetched yet`. */
export function fetchedText(state: RepositoryState, now = Date.now()): string {
  if (state.fetchedAt === null) return 'Not fetched yet';
  const seconds = Math.max(0, (now - Date.parse(state.fetchedAt)) / 1000);
  if (seconds < 60) return 'Fetched just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `Fetched ${plural(minutes, 'minute')} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `Fetched ${plural(hours, 'hour')} ago`;
  return `Fetched ${plural(Math.floor(hours / 24), 'day')} ago`;
}

/** The choices of **New branches start from**, naming the branches. */
export function branchStartChoices(
  state: RepositoryState,
): { value: string; text: string }[] {
  return [
    {
      value: 'default',
      text:
        state.defaultBranch === null
          ? 'The default branch'
          : `The default branch (${state.defaultBranch})`,
    },
    {
      value: 'current',
      text:
        state.branch === null
          ? 'The checked-out commit'
          : `The checked-out branch (${state.branch})`,
    },
  ];
}
