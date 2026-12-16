/**
 * What the host finds in the chosen project's folders (#1219): whether each
 * is a repository and its branch, for the Code part. Branches change outside
 * Ariadne, so it looks again when the window comes back to the front and
 * when the project's folders change, and only while a Code part shows.
 */
import type { Project, ProjectWorkspace } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { CodeState } from './code-part.ts';

export interface WorkspaceWatch {
  /** What was found for `project`; nothing yet, or why not. */
  state(project: Project): CodeState;
  /**
   * Looks at `project`'s folders, unless it already did for these folders
   * (`again` looks anyway). Does nothing while no Code part shows.
   */
  watch(project: Project | undefined, again?: boolean): void;
}

export function createWorkspaceWatch(
  api: Pick<AriadneBridge, 'call'>,
  /** Redraws the parts once a look finished. */
  changed: () => void,
): WorkspaceWatch {
  const loads = latestAnswer();
  let found: ProjectWorkspace | undefined;
  let failed = false;
  /** The project and folders last looked at. */
  let lookedAt = '';
  let current: Project | undefined;
  let looking = false;

  const keyOf = (project: Project) =>
    JSON.stringify([project.id, project.folders.map((f) => f.path)]);

  function look(project: Project): void {
    lookedAt = keyOf(project);
    const asked = loads.ask();
    looking = true;
    api.call('projects.workspace', { projectId: project.id }).then(
      (answer) => {
        if (asked.stale()) return;
        looking = false;
        found = answer;
        failed = false;
        changed();
      },
      () => {
        if (asked.stale()) return;
        looking = false;
        failed = true;
        changed();
      },
    );
  }

  // Each look starts Git per folder: focus moving back and forth while one is
  // on its way starts no more.
  window.addEventListener('focus', () => {
    if (current && !looking) look(current);
  });

  return {
    state(project) {
      return {
        workspace: found?.projectId === project.id ? found : undefined,
        failed: failed && found?.projectId !== project.id,
      };
    },
    watch(project, again = false) {
      current = project;
      if (!project) {
        loads.drop();
        looking = false;
        return;
      }
      if (!again && keyOf(project) === lookedAt) return;
      if (found?.projectId !== project.id) failed = false;
      look(project);
    },
  };
}
