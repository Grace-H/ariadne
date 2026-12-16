import { describe, expect, it } from 'vitest';
import { state } from './test-state.ts';
import {
  branchStartChoices,
  branchText,
  changesText,
  defaultBranchText,
  fetchedText,
  syncText,
} from './state-text.ts';

describe('a repository’s state in words', () => {
  it('names the branch, and a detached head', () => {
    expect(branchText(state())).toBe('On feature/x');
    expect(branchText(state({ branch: null }))).toBe('No branch checked out');
    expect(defaultBranchText(state())).toBe('Default branch main');
    expect(defaultBranchText(state({ defaultBranch: null }))).toBe(
      'No default branch known',
    );
  });

  it('says how far it is from the remote, or why there is nothing to compare', () => {
    expect(syncText(state())).toBe('Up to date with origin/main');
    expect(syncText(state({ behind: 2, ahead: 1 }))).toBe(
      '2 behind, 1 ahead of origin/main',
    );
    expect(syncText(state({ behind: 1200 }))).toBe(
      '1,200 behind of origin/main',
    );
    expect(syncText(state({ ahead: 3 }))).toBe('3 ahead of origin/main');
    expect(syncText(state({ remote: false }))).toBe(
      'No remote: nothing to fetch from',
    );
    expect(syncText(state({ comparedWith: null }))).toBe(
      'feature/x has no upstream yet',
    );
    expect(syncText(state({ comparedWith: null, branch: null }))).toBe(
      'Not on a branch: nothing to compare with the remote',
    );
  });

  it('counts uncommitted files', () => {
    expect(changesText(state())).toBe('No uncommitted changes');
    expect(changesText(state({ changes: 1 }))).toBe(
      '1 file with uncommitted changes',
    );
    expect(changesText(state({ changes: 12 }))).toBe(
      '12 files with uncommitted changes',
    );
  });

  it('says when it was last fetched', () => {
    const now = Date.parse('2026-12-16T12:00:00Z');
    const at = (ms: number) =>
      fetchedText(state({ fetchedAt: new Date(now - ms).toISOString() }), now);
    expect(fetchedText(state(), now)).toBe('Not fetched yet');
    expect(at(10_000)).toBe('Fetched just now');
    expect(at(60_000)).toBe('Fetched 1 minute ago');
    expect(at(5 * 60_000)).toBe('Fetched 5 minutes ago');
    expect(at(3 * 3_600_000)).toBe('Fetched 3 hours ago');
    expect(at(3 * 86_400_000)).toBe('Fetched 3 days ago');
  });

  it('names the branches in where new branches start', () => {
    expect(branchStartChoices(state())).toEqual([
      { value: 'default', text: 'The default branch (main)' },
      { value: 'current', text: 'The checked-out branch (feature/x)' },
    ]);
    expect(
      branchStartChoices(state({ defaultBranch: null, branch: null })).map(
        (choice) => choice.text,
      ),
    ).toEqual(['The default branch', 'The checked-out commit']);
  });
});
