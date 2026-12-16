/**
 * The Code part of a sidebar (#1219): the project's repositories, each a row
 * with the branch checked out there. Pressing a row shows the folder in the
 * system's file manager; the copy button beside it copies the path. Pull
 * requests and issues join the part once #901 provides them.
 */
import type {
  LinkedFolderState,
  Project,
  ProjectWorkspace,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import { fillNavRow } from '../nav-row.ts';

/** What the Code part lets a row do. */
export interface CodeActions {
  /** Shows the folder in the system's file manager. */
  openFolder(path: string): void;
  /** Copies the folder's path to the clipboard. */
  copyPath(path: string): void;
  /** Opens Settings › Projects on the project's linked folders. */
  openFolders(project: Project): void;
}

/** What the Code part reads: the workspace the host found, or why not. */
export interface CodeState {
  workspace: ProjectWorkspace | undefined;
  failed: boolean;
}

/** The folder's last name, for a row. */
function folderName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  return (
    trimmed.slice(
      Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1,
    ) || path
  );
}

/** What a row says beside the name, and its tooltip's second line. */
function note(
  found: LinkedFolderState | undefined,
  failed: boolean,
): { text: string; hint: string } {
  if (found?.state === 'repository')
    return found.branch === null
      ? { text: 'detached', hint: 'HEAD is not on a branch' }
      : { text: found.branch, hint: `Branch ${found.branch}` };
  if (found?.state === 'folder')
    return { text: '', hint: 'Not a Git repository' };
  if (found?.state === 'missing') return { text: '', hint: 'Not found' };
  return {
    text: '',
    hint: failed ? 'Could not look at the folder' : 'Looking at the folder…',
  };
}

function repositoryRow(
  project: Project,
  folder: Project['folders'][number],
  state: CodeState,
  actions: CodeActions,
): HTMLElement {
  const found = state.workspace?.folders.find((f) => f.path === folder.path);
  const missing = folder.missing || found?.state === 'missing';
  const { text, hint } = note(found, state.failed);
  const open = button('', () =>
    missing ? actions.openFolders(project) : actions.openFolder(folder.path),
  );
  open.className = 'nav-row part-row';
  fillNavRow(
    open,
    found?.state === 'repository' ? 'repository' : 'folder',
    folderName(folder.path),
  );
  if (text)
    open.append(el('span', { className: 'part-note', textContent: text }));
  open.title = missing
    ? `${folder.path} (not found). Press to fix the link.`
    : `${folder.path}\n${hint}\nPress to show it in the file manager.`;
  if (missing) open.dataset['gone'] = 'true';
  open.dataset['focusKey'] = `code:${folder.path}`;
  const copy = button('', () => actions.copyPath(folder.path));
  copy.className = 'part-action';
  copy.append(icon('copy'));
  copy.setAttribute(
    'aria-label',
    `Copy the path of ${folderName(folder.path)}`,
  );
  copy.title = 'Copy path';
  copy.dataset['focusKey'] = `code-copy:${folder.path}`;
  return el('div', { className: 'part-item' }, open, copy);
}

/** The Code section: a row per linked folder, or a row that links one. */
export function drawCode(
  project: Project,
  state: CodeState,
  actions: CodeActions,
): HTMLElement {
  const rows =
    project.folders.length === 0
      ? [linkRow(project, actions)]
      : project.folders.map((folder) =>
          repositoryRow(project, folder, state, actions),
        );
  const heading = el('h2', {
    className: 'sidebar-heading',
    textContent: 'Code',
  });
  // An agent working in the project edits its folders: a dot says so.
  heading.dataset['working'] = `project:${project.id}`;
  const list = el('div', { className: 'part-rows' }, ...rows);
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', 'Code');
  return el('div', { className: 'part-section' }, heading, list);
}

function linkRow(project: Project, actions: CodeActions): HTMLElement {
  const row = button('', () => actions.openFolders(project));
  row.className = 'nav-row part-row';
  fillNavRow(row, 'folderPlus', 'Link a folder');
  return row;
}
