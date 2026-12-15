import type { Project } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import type { ShowNotice } from '../notice.ts';

/**
 * Asks for folders with the system's folder picker and links each one to
 * `project`, one after another. Shows each project the host answered with
 * through `take` (even when a later folder failed) and says how many were
 * linked. Settles with the project as last saved, undefined when none was
 * picked or linked; rejects with the first failure.
 */
export async function linkFolders(
  context: {
    api: Pick<AriadneBridge, 'call' | 'pickFolders'>;
    take(project: Project): void;
    showNotice: ShowNotice;
  },
  project: Pick<Project, 'id'>,
): Promise<Project | undefined> {
  const paths = await context.api.pickFolders();
  let latest: Project | undefined;
  let linked = 0;
  try {
    for (const path of paths) {
      latest = await context.api.call('projects.addFolder', {
        id: project.id,
        path,
      });
      linked += 1;
    }
  } finally {
    if (latest) {
      context.take(latest);
      context.showNotice(
        `Linked ${linked} ${linked === 1 ? 'folder' : 'folders'} to ${latest.name}.`,
      );
    }
  }
  return latest;
}
