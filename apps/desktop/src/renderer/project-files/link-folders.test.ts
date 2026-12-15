import type { Project } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { linkFolders } from './link-folders.ts';

const saved = (name: string) => ({ id: 'p1', name }) as Project;

function setup(paths: string[], failOn?: string) {
  const call = vi.fn(async (_method: string, params: { path: string }) => {
    if (params.path === failOn) throw new Error('not a folder');
    return saved('Game');
  });
  const context = {
    api: { call: call as never, pickFolders: vi.fn(async () => paths) },
    take: vi.fn(),
    showNotice: vi.fn(),
  };
  return { call, context };
}

describe('linkFolders', () => {
  it('links each folder the picker returns and says how many', async () => {
    const { call, context } = setup(['/a', '/b']);
    const project = await linkFolders(context, { id: 'p1' });
    expect(call).toHaveBeenCalledTimes(2);
    expect(call).toHaveBeenCalledWith('projects.addFolder', {
      id: 'p1',
      path: '/b',
    });
    expect(context.take).toHaveBeenCalledWith(project);
    expect(context.showNotice).toHaveBeenCalledWith(
      'Linked 2 folders to Game.',
    );
  });

  it('does nothing when the picker is closed', async () => {
    const { call, context } = setup([]);
    expect(await linkFolders(context, { id: 'p1' })).toBeUndefined();
    expect(call).not.toHaveBeenCalled();
    expect(context.showNotice).not.toHaveBeenCalled();
  });

  it('shows what did get linked when a later folder fails', async () => {
    const { context } = setup(['/a', '/bad'], '/bad');
    await expect(linkFolders(context, { id: 'p1' })).rejects.toThrow(
      'not a folder',
    );
    expect(context.take).toHaveBeenCalledTimes(1);
    expect(context.showNotice).toHaveBeenCalledWith('Linked 1 folder to Game.');
  });
});
