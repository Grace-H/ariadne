import { describe, expect, it } from 'vitest';
import { workFolders } from './projects.ts';

const linked = [{ path: '/code/a' }, { path: '/code/b' }];

describe('workFolders', () => {
  it('lists the linked folders, never the shared one beside them', () => {
    expect(workFolders({ folders: linked, sharedFolder: '/shared' })).toEqual([
      '/code/a',
      '/code/b',
    ]);
  });

  it('falls back to the shared folder when nothing is linked', () => {
    expect(workFolders({ folders: [], sharedFolder: '/shared' })).toEqual([
      '/shared',
    ]);
  });

  it('is empty with neither', () => {
    expect(workFolders({ folders: [], sharedFolder: null })).toEqual([]);
    expect(workFolders({ folders: [] })).toEqual([]);
  });
});
