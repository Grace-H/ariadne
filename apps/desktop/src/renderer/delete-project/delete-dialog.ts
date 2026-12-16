import { MAX_DELETED_FILES, type Project } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button, el, uniqueId } from '../dom.ts';
import {
  announcingLine,
  cancelsOnEscapeOrOutside,
  modalDialog,
  setOthersInert,
} from '../modal.ts';

export interface DeleteProjectOptions {
  api: Pick<AriadneBridge, 'call' | 'trashSharedFiles'>;
  project: Pick<Project, 'id' | 'name'>;
  /** Gets the keyboard back when the dialog closes without a delete. */
  opener: HTMLElement | null;
  /** The project went. */
  onDeleted(): void;
  onError(error: unknown): void;
}

/** What the project's shared folder is, as the dialog asks about it. */
interface Folder {
  path: string;
  files: number | null;
  more: boolean;
}

/** `12 files`, `1 file`, `more than 2,000 files`, or nothing counted. */
export function filesText(folder: Pick<Folder, 'files' | 'more'>): string {
  if (folder.files === null) return 'its files';
  const count = folder.files.toLocaleString('en');
  const noun = folder.files === 1 ? 'file' : 'files';
  return folder.more ? `more than ${count} files` : `${count} ${noun}`;
}

/**
 * **Delete project** (#1084): says what goes (its run copies) and what stays
 * (its pages and tasks, its repository folders), and asks what to do with
 * its shared folder: **Keep the folder**, the default, or **Move to trash**,
 * which sends what is in it to the system trash, where Put back finds it.
 * Repository folders are never touched.
 */
export function openDeleteProject(options: DeleteProjectOptions): {
  close(): void;
} {
  const { api, project } = options;
  let open = true;
  let busy = false;
  let checked = false;
  let folder: Folder | undefined;
  const titleId = uniqueId('delete-project-title');
  const title = el('h2', {
    className: 'dialog-title',
    id: titleId,
    textContent: `Delete ${project.name}?`,
  });
  const body = el('div', { className: 'delete-project-body' });
  const problem = announcingLine('clone-problem', 'alert');
  const cancel = button('Cancel', () => !busy && close(true));
  const confirm = button('Delete project', () => void remove(), {
    className: 'danger',
  });
  const actions = el('div', { className: 'dialog-actions' }, cancel, confirm);
  const backdrop = modalDialog(titleId, title, body, actions);
  backdrop.firstElementChild?.classList.add('delete-project');

  const group = uniqueId('delete-folder');
  const keep = choice(group, 'keep', 'Keep the folder', true);
  const trash = choice(group, 'trash', 'Move to trash', false);
  const folderBox = el('fieldset', {
    className: 'delete-folder',
    hidden: true,
  });

  body.append(
    el('p', {
      textContent:
        'Its pages and tasks stay, in no project. Repository folders are never touched, but the run copies Ariadne made are removed: uncommitted work in them is lost.',
    }),
    folderBox,
    problem,
  );

  function drawFolder(found: Folder): void {
    folder = found;
    folderBox.replaceChildren(
      el('legend', {
        textContent: `Shared folder: ${found.path} (${filesText(found)})`,
      }),
      keep.label,
      trash.label,
    );
    folderBox.hidden = false;
  }

  function close(returnFocus: boolean): void {
    if (!open) return;
    open = false;
    setOthersInert(backdrop, false);
    backdrop.remove();
    if (returnFocus && options.opener?.isConnected) options.opener.focus();
  }

  function say(text: string): void {
    problem.textContent = text;
    problem.hidden = text === '';
  }

  async function remove(): Promise<void> {
    if (busy || !checked) return;
    busy = true;
    say('');
    let trashed = false;
    // Stays enabled, so the keyboard stays on it.
    confirm.setAttribute('aria-disabled', 'true');
    confirm.textContent = 'Deleting…';
    try {
      const toTrash = folder !== undefined && trash.input.checked;
      if (toTrash) {
        await emptyFolder(api, project.id);
        trashed = true;
      }
      await api.call('projects.delete', {
        id: project.id,
        ...(toTrash ? { removeSharedFolder: true } : {}),
      });
      close(false);
      options.onDeleted();
    } catch (error) {
      say(
        `${error instanceof Error ? error.message : 'Could not delete the project.'}${trashed ? ' Its files are already in the trash; Put back brings them home.' : ''}`,
      );
      busy = false;
      confirm.removeAttribute('aria-disabled');
      confirm.textContent = 'Delete project';
      confirm.focus();
    }
  }

  confirm.addEventListener(
    'click',
    (event) => {
      if (busy) event.stopImmediatePropagation();
    },
    { capture: true },
  );
  cancelsOnEscapeOrOutside(backdrop, () => !busy && close(true));
  document.body.append(backdrop);
  backdrop.hidden = false;
  setOthersInert(backdrop, true);
  cancel.focus();
  // Delete waits for the question about the shared folder, or its absence.
  confirm.setAttribute('aria-disabled', 'true');

  // Only a shared folder that is there gets the question.
  void api
    .call('projects.sharedFolder', { projectId: project.id, count: true })
    .then((state) => {
      if (!open || state.state !== 'ready') return;
      drawFolder({ path: state.path, files: state.files, more: state.more });
    })
    .catch(() =>
      say('Could not look at the shared folder, so it will be kept.'),
    )
    .finally(() => {
      checked = true;
      confirm.removeAttribute('aria-disabled');
    });
  return { close: () => close(true) };
}

/** Moves what is in the shared folder to the trash, leaving it empty. */
async function emptyFolder(
  api: DeleteProjectOptions['api'],
  projectId: string,
): Promise<void> {
  const listing = await api.call('sharedFiles.list', { projectId });
  if (listing.truncated || listing.entries.length > MAX_DELETED_FILES)
    throw new Error(
      'The shared folder holds too many items to move at once. Move them to the trash yourself, or keep the folder.',
    );
  if (listing.entries.length === 0) return;
  const { token } = await api.call('sharedFiles.delete', {
    projectId,
    paths: listing.entries.map((entry) => entry.path),
  });
  await api.trashSharedFiles(token);
}

/** A radio of the shared folder's question, with its label. */
function choice(group: string, value: string, text: string, checked: boolean) {
  const input = el('input', { type: 'radio', name: group, value, checked });
  const label = el('label', { className: 'delete-choice' }, input, text);
  return { input, label };
}
