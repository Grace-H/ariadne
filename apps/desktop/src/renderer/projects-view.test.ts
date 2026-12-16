// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  fakeProjectsHost,
  testProject,
} from './project-settings/fake-projects-host.ts';
import { createProjectsView, projectSummary } from './projects-view.ts';
import type { Project } from '@ariadne/contracts';

function setup(initial: Project[] = []) {
  document.body.innerHTML = '<section id="projects" hidden></section>';
  const root = document.querySelector<HTMLElement>('#projects')!;
  const host = fakeProjectsHost(initial);
  const errors: unknown[] = [];
  const onSelect = vi.fn();
  const asked: HTMLElement[] = [];
  const deletes: { project: Project; opener: HTMLElement }[] = [];
  const openSettings = vi.fn();
  const view = createProjectsView({
    root,
    projects: host.active,
    archived: host.archived,
    // As the window does: the host's answer, then the list.
    onArchive: async (target, archived) => {
      await host.call('projects.update', { id: target.id, archived });
    },
    onNew: (opener) => asked.push(opener),
    onDelete: (project, opener, after) => {
      deletes.push({ project, opener });
      after();
    },
    onSelect,
    openSettings,
    onError: (error) => errors.push(error),
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const names = () =>
    [...root.querySelectorAll('.project-list-title')].map(
      (name) => name.textContent,
    );
  return {
    root,
    view,
    host,
    errors,
    asked,
    deletes,
    settle,
    names,
    onSelect,
    openSettings,
  };
}

const press = (root: HTMLElement, label: string) =>
  root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();

describe('projects view', () => {
  it('opens the New project walk-through from its button', () => {
    const { root, view, asked } = setup();
    view.show();
    const make = root.querySelector<HTMLButtonElement>('#new-project')!;
    expect(make.textContent).toBe('New project…');
    make.click();
    expect(asked).toEqual([make]);
  });

  it('puts the keyboard on New project while there is no project', () => {
    const { root, view } = setup();
    view.show();
    expect(root.querySelector<HTMLElement>('.empty-state')!.hidden).toBe(false);
    expect(document.activeElement).toBe(root.querySelector('#new-project'));
  });

  it('opens a project’s settings, and the project to work in', () => {
    const game = testProject('Game', {
      folders: [
        { path: '/code/game', missing: false },
        { path: '/old', missing: true },
      ],
    });
    const { root, view, openSettings, onSelect } = setup([game]);
    view.show();
    expect(root.querySelector('.project-summary')?.textContent).toBe(
      '2 folders, 1 not found',
    );
    press(root, 'Settings of Game');
    expect(openSettings).toHaveBeenCalledWith(game.id);
    press(root, 'Show only Game');
    expect(onSelect).toHaveBeenCalledWith(game.id);
  });

  it('says how many folders a project links', () => {
    expect(projectSummary(testProject('A'))).toBe('No folders linked');
    expect(
      projectSummary(
        testProject('B', { folders: [{ path: '/b', missing: false }] }),
      ),
    ).toBe('1 folder');
  });
});

describe('archived projects', () => {
  it('restores an archived project with the keyboard on its settings', async () => {
    const done = testProject('Done', {
      archivedAt: '2026-12-11T10:00:00.000Z',
    });
    const { root, view, settle, names } = setup([testProject('Game'), done]);
    view.show();
    expect(names()).toEqual(['Game']);
    press(root, 'Restore Done');
    await settle();
    expect(names()).toEqual(['Game', 'Done']);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Settings of Done',
    );
    expect(root.querySelector<HTMLElement>('.archived-section')!.hidden).toBe(
      true,
    );
  });

  it('asks before deleting an archived project, and says it is gone', () => {
    const done = testProject('Done', {
      archivedAt: '2026-12-11T10:00:00.000Z',
    });
    const { root, view, deletes } = setup([done]);
    view.show();
    const remove = root.querySelector<HTMLButtonElement>(
      '.archived-projects .project-delete',
    )!;
    remove.click();
    expect(deletes).toEqual([{ project: done, opener: remove }]);
    expect(root.querySelector('[role="status"]')?.textContent).toContain(
      'Deleted Done',
    );
  });

  it('says so when every project is archived', () => {
    const { root, view } = setup([
      testProject('Done', { archivedAt: '2026-12-11T10:00:00.000Z' }),
    ]);
    view.show();
    expect(root.querySelector('.empty-state')?.textContent).toContain(
      'Every project is archived',
    );
  });
});
