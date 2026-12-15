// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import type { RunsContext } from './context.ts';
import { createProjectChoice } from './project-choice.ts';

const project = (
  id: string,
  folders: string[],
  sharedFolder: string | null = null,
): Project =>
  ({
    id,
    name: `Project ${id}`,
    icon: '',
    folders: folders.map((path) => ({ path, missing: false })),
    sharedFolder,
  }) as unknown as Project;

function choiceFor(projects: Project[], selected?: string) {
  const context = {
    projects: () => projects,
    archivedProjects: () => [],
    selectedProject: () => selected,
  } as unknown as RunsContext;
  return createProjectChoice(context);
}

describe('project choice', () => {
  it('offers a project that has only a shared folder', () => {
    const choice = choiceFor([
      project('a', ['/code/a']),
      project('b', [], '/s'),
    ]);
    expect(choice.any).toBe(true);
    expect(choice.pick('b')).toBe(true);
    expect(choice.projectId).toBe('b');
    expect(choice.why).toBe('');
    // Its only work folder is the shared one, so there is nothing to pick.
    expect(choice.folder).toBeUndefined();
  });

  it('keeps an asked-for project that cannot run, says why, and never swaps', () => {
    const choice = choiceFor([project('a', ['/code/a']), project('b', [])]);
    expect(choice.pick('b')).toBe(false);
    expect(choice.projectId).toBe('b');
    expect(choice.why).toContain('Project b has no linked or shared folder');
    // The user picking another project clears it.
    choice.pick('a');
    expect(choice.projectId).toBe('a');
    expect(choice.why).toBe('');
  });
});
