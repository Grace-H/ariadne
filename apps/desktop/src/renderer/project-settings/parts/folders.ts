import type { Project } from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { createIdentitySuggestions } from '../../identities/identity-suggestions.ts';
import { linkFolders } from '../../project-files/link-folders.ts';
import { createCloneRows } from '../../repository-clone/clone-rows.ts';
import type { ProjectSettingsContext, ProjectSettingsGroup } from '../group.ts';

/**
 * The folders on disk a project links, where its agent runs work, with
 * Undo after an unlink, and **Add repository…**, which clones one into a
 * new folder and links it (#1199), with each clone's progress. Linking one
 * whose GitHub owner another identity knows offers that identity.
 */
export const foldersGroup: ProjectSettingsGroup = {
  id: 'folders',
  title: 'Folders',
  settings: [
    {
      label: 'Link folder',
      help: 'The folders on disk where the project’s agent runs work.',
      keywords: ['folders', 'repository', 'repo', 'directory', 'unlink'],
      anchor: 'project-settings-link-folder',
    },
    {
      label: 'Add repository',
      help: 'Clones a repository from its address into a new folder, as the project’s identity, and links it.',
      keywords: ['clone', 'git', 'github', 'repository', 'repo', 'download'],
      anchor: 'project-settings-add-repository',
    },
  ],
  mount(context) {
    const suggestions = createIdentitySuggestions({
      api: context.api,
      changed: context.redraw,
    });
    const saveIdentity = (project: Project) => (identityId: string) =>
      context.save(project.id, { identityId });
    const clones = createCloneRows({
      clones: context.clones,
      onError: context.onError,
      focusAfter: () => context.focus('add-repository'),
    });

    function draw(project: Project): Node[] {
      const list = el('ul', { className: 'project-folders' });
      list.setAttribute('aria-label', `Folders of ${project.name}`);
      list.append(
        ...project.folders.map((folder) => folderRow(context, project, folder)),
      );
      if (project.folders.length === 0) {
        list.append(
          el('li', {
            className: 'hint',
            textContent: 'No folders linked yet.',
          }),
        );
      }
      const add = button('Link folder…', () => link(project), {
        id: 'project-settings-link-folder',
        className: 'link-folder',
      });
      add.dataset['focusKey'] = 'link-folder';
      const clone = button(
        'Add repository…',
        () => context.clones.open(project, clone),
        { id: 'project-settings-add-repository' },
      );
      clone.dataset['focusKey'] = 'add-repository';
      clone.disabled = project.archivedAt !== null;
      const offer = suggestions.element(project, saveIdentity(project));
      return [
        el('p', {
          className: 'settings-intro',
          textContent:
            'Agent runs work in these folders, and see only this project’s pages and tasks there. Ariadne only remembers where they are.',
        }),
        list,
        clones.element(project),
        ...(offer ? [offer] : []),
        el('div', { className: 'settings-actions' }, add, clone),
      ];
    }

    /** Links the folders the user picks, one after another. */
    function link(project: Project): void {
      linkFolders(context, project)
        .then((latest) => {
          if (latest) suggestions.ask(latest.id);
        })
        .catch(context.onError);
    }

    return { draw };
  },
};

/** One linked folder, marked when it is not on this computer, with Unlink. */
function folderRow(
  context: ProjectSettingsContext,
  project: Project,
  folder: Project['folders'][number],
): HTMLLIElement {
  const path = el('span', {
    className: 'folder-path',
    textContent: folder.path,
  });
  const row = el('li', {}, path);
  if (folder.cloned) {
    const from = el('span', {
      className: 'folder-cloned',
      textContent: clonedText(folder.cloned),
    });
    path.append(from);
  }
  if (folder.missing) {
    row.append(
      el('span', {
        className: 'badge',
        textContent: 'Folder not found',
        title: 'This folder is not on this computer right now.',
      }),
      ...repairButtons(context, project, folder),
    );
  }
  const unlink = button('Unlink', () => {
    context.api
      .call('projects.removeFolder', { id: project.id, path: folder.path })
      .then((updated) => {
        context.take(updated);
        context.focus('link-folder');
        context.showNotice(`Unlinked ${folder.path}.`, {
          label: 'Undo',
          name: `Link ${folder.path} again`,
          run: () =>
            void context.api
              .call('projects.addFolder', { id: project.id, path: folder.path })
              .then(context.take)
              .catch(context.onError),
        });
      })
      .catch(context.onError);
  });
  unlink.className = 'quiet small';
  unlink.setAttribute('aria-label', `Unlink ${folder.path}`);
  unlink.dataset['focusKey'] = `unlink:${folder.path}`;
  row.append(unlink);
  return row;
}

/**
 * **Clone again…** (a folder Ariadne cloned, so its address is known) and
 * **Find it…** for a linked folder that is not on this computer: the
 * first clones it to the same place or another, the second moves the link
 * to where it is now. Neither is offered for an archived project.
 */
function repairButtons(
  context: ProjectSettingsContext,
  project: Project,
  folder: Project['folders'][number],
): HTMLButtonElement[] {
  if (project.archivedAt !== null) return [];
  const find = button(
    'Find it…',
    () => {
      context.clones.find(project, folder.path).catch(context.onError);
    },
    { title: 'Pick where the folder is now: the link moves there' },
  );
  find.className = 'quiet small';
  find.setAttribute('aria-label', `Find ${folder.path}`);
  find.dataset['focusKey'] = `find:${folder.path}`;
  if (!folder.cloned) return [find];
  const again = button(
    'Clone again…',
    () => context.clones.again(project, folder, again),
    { title: 'Clone it again from the address it came from' },
  );
  again.className = 'quiet small';
  again.setAttribute('aria-label', `Clone ${folder.path} again`);
  again.dataset['focusKey'] = `again:${folder.path}`;
  return [again, find];
}

/** `Cloned from github.com/acme/game · default branch main`. */
function clonedText({
  url,
  defaultBranch,
}: NonNullable<Project['folders'][number]['cloned']>): string {
  const from = url.replace(/^https:\/\//, '').replace(/\.git$/, '');
  return defaultBranch === null
    ? `Cloned from ${from}`
    : `Cloned from ${from} · default branch ${defaultBranch}`;
}
