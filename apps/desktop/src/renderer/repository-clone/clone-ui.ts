import type {
  Project,
  ProjectFolder,
  RepositoryClone,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import type { FollowHostApi } from '../follow-host.ts';
import type { ShowNotice } from '../notice.ts';
import { linkFolders } from '../project-files/link-folders.ts';
import { openCloneDialog } from './clone-dialog.ts';
import { fixFor } from './clone-text.ts';
import { followClones, type CloneFollower } from './follow-clones.ts';

export interface CloneUiOptions {
  api: FollowHostApi &
    Pick<AriadneBridge, 'call' | 'pickFolders' | 'openFolder'>;
  showNotice: ShowNotice;
  onError(error: unknown): void;
  /** Opens Settings on a section, as `section#anchor`. */
  openSettings(target: string): void;
  /** Opens Settings › Projects at the project's Folders group. */
  openFolders(projectId: string): void;
  /** Shows a project the host answered with, in every view of the window. */
  take(project: Project): void;
}

/**
 * Cloning repositories in the window: the list, and the dialog. Also the
 * other ways a project gets or finds a repository folder: **Link
 * folder…**, and **Clone again** and **Find it** for one that went missing
 * (#1201).
 */
export interface CloneUi {
  readonly follower: CloneFollower;
  /**
   * **Add repository…** for `project`; with `retry`, starting from a clone
   * that failed. The keyboard goes back to `opener` when it closes.
   */
  open(
    project: Pick<Project, 'id' | 'name'>,
    opener: HTMLElement | null,
    retry?: RepositoryClone,
  ): void;
  /**
   * The fix for a clone that failed: **Sign in as …** opens Settings ›
   * Identities, the others open the dialog again with its address.
   */
  fix(
    project: Pick<Project, 'id' | 'name'>,
    clone: RepositoryClone,
    opener: HTMLElement | null,
  ): void;
  /**
   * **Clone again** for a linked folder that is not on this computer: the
   * dialog with its recorded address and place, to clone it there or in
   * another folder. Does nothing for a folder with no recorded address.
   */
  again(
    project: Pick<Project, 'id' | 'name'>,
    folder: ProjectFolder,
    opener: HTMLElement | null,
  ): void;
  /**
   * **Find it**: asks where a missing linked folder is now, and moves the
   * link there, keeping its place. Settles once done, with Undo shown.
   */
  find(project: Pick<Project, 'id'>, path: string): Promise<void>;
  /** **Link folder…**: asks for folders and links them to `project`. */
  link(project: Pick<Project, 'id'>): void;
}

/**
 * The window's clones (#1199). A clone started here that ends while its
 * dialog is closed says so in a notice, with a way to its project's folders.
 */
export function createCloneUi(options: CloneUiOptions): CloneUi {
  const follower = followClones(options.api, options.onError);
  /** Clones started in this window, still working. */
  const started = new Set<string>();
  let dialog: { close(): void; following(): string | undefined } | undefined;

  follower.onChange((clones) => {
    for (const clone of clones) {
      if (!started.has(clone.id) || clone.state === 'cloning') continue;
      started.delete(clone.id);
      if (dialog?.following() === clone.id) continue;
      tellEnded(clone);
    }
  });

  function tellEnded(clone: RepositoryClone): void {
    if (clone.state === 'done')
      options.showNotice(`Cloned ${clone.name} into ${clone.folder}.`);
    else if (clone.state === 'failed')
      options.showNotice(`Couldn’t clone ${clone.name}.`, {
        label: 'Show',
        name: `Show why ${clone.name} wasn’t cloned`,
        run: () => options.openFolders(clone.projectId),
      });
  }

  const ui: CloneUi = {
    follower,
    fix(project, clone, opener) {
      if (fixFor(clone.problem?.kind ?? 'failed') === 'sign-in') {
        options.openSettings('identities');
        return;
      }
      follower.dismiss(clone.id).catch(options.onError);
      ui.open(project, opener, clone);
    },
    open: (project, opener, retry) => show(project, opener, retry),
    again(project, folder, opener) {
      if (!folder.cloned) return;
      show(project, opener, undefined, {
        address: folder.cloned.url,
        folder: folder.path,
      });
    },
    async find(project, path) {
      const [picked] = await options.api.pickFolders('find');
      if (picked === undefined) return;
      options.take(
        await options.api.call('projects.moveFolder', {
          id: project.id,
          path,
          to: picked,
        }),
      );
      options.showNotice(`Linked ${picked} in place of ${path}.`, {
        label: 'Undo',
        name: `Link ${path} again`,
        run: () =>
          void options.api
            .call('projects.moveFolder', {
              id: project.id,
              path: picked,
              to: path,
            })
            .then(options.take)
            .catch(options.onError),
      });
    },
    link(project) {
      linkFolders(options, project).catch(options.onError);
    },
  };

  /** The dialog, from a failed clone to retry or a missing folder to clone again. */
  function show(
    project: Pick<Project, 'id' | 'name'>,
    opener: HTMLElement | null,
    retry?: RepositoryClone,
    again?: { address: string; folder: string },
  ): void {
    dialog?.close();
    dialog = openCloneDialog({
      api: options.api,
      clones: {
        ...follower,
        start: async (projectId, address, folder, extra) => {
          const clone = await follower.start(projectId, address, folder, {
            ...extra,
            replaces: again?.folder,
          });
          started.add(clone.id);
          return clone;
        },
      },
      project,
      opener,
      retry: again ?? (retry && { address: retry.url, folder: retry.folder }),
      replaces: again?.folder,
      pickFirst:
        retry !== undefined &&
        fixFor(retry.problem?.kind ?? 'failed') === 'pick-folder',
      openIdentities: () => options.openSettings('identities'),
      onError: options.onError,
      onClose: () => (dialog = undefined),
    });
  }
  return ui;
}
