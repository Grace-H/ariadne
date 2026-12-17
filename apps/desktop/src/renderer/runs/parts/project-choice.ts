import {
  noWorkFolderReason,
  workFolders,
  type Project,
} from '@ariadne/contracts';
import type { RunsContext } from './context.ts';
import {
  identitySetup,
  identityOf,
  onIdentities,
} from '../../identities/identity-setup.ts';
import { el } from '../../dom.ts';
import { createPicker } from '../../picker/picker.ts';

export interface ProjectChoice {
  /** The project and folder fields; the folder shows only when there is a choice. */
  readonly fields: HTMLElement[];
  /** The project chosen, or '' when no project links a folder. */
  readonly projectId: string;
  /** Empty follows the project, even if its identity changes before launch. */
  readonly worksAs: ReturnType<typeof worksAsPicker>;
  readonly account: Pick<Project, 'identityId'> | undefined;
  /** The folder chosen, when the project links more than one. */
  readonly folder: string | undefined;
  /** Whether any project can run: it links a folder or has a shared one. */
  readonly any: boolean;
  /**
   * Why the project asked for with `pick` cannot run, or '' when it can.
   * It stays chosen, so nothing runs in another project by mistake.
   */
  readonly why: string;
  /** Whether a project can run and the one asked for, if any, can too. */
  readonly ready: boolean;
  /** Redraws the choices, keeping the user's. */
  render(): void;
  /**
   * Starts from `projectId` when it can run, whatever was picked before.
   * With `folder` (null for the project's only one), also picks that folder
   * and says whether both could be picked as asked.
   */
  pick(projectId: string, folder?: string | null): boolean;
  /** Runs when the user picks another project or folder. */
  onChange(listener: () => void): void;
}

/** Where a new run works: a project with a work folder, and the folder. */
export function createProjectChoice(context: RunsContext): ProjectChoice {
  const projectSelect = createPicker({ className: 'field new-run-project' });
  const folderSelect = createPicker({ className: 'field new-run-folder' });
  const currentProject = () =>
    context.projects().find((p) => p.id === projectSelect.value);
  const worksAs = worksAsPicker(currentProject);
  const folderField = field('Folder', folderSelect);
  const whyHint = el('p', { className: 'hint new-run-why' });
  whyHint.hidden = true;
  /** The project asked for that cannot run: shown, never swapped. */
  let refused: Project | undefined;
  /** Why the project shown cannot run, or ''. */
  let why = '';

  /** Projects with a linked or shared folder: only those can run Claude Code. */
  const runnable = () =>
    context.projects().filter((p) => noWorkFolderReason(p) === '');

  function render(): void {
    const choices = [...runnable()];
    // Keep a refused project in the list so the picker says what was asked.
    const live =
      refused && context.projects().find((p) => p.id === refused?.id);
    refused = live && noWorkFolderReason(live) !== '' ? live : undefined;
    if (refused) choices.push(refused);
    // Keep the user's choice through redraws; start from the sidebar's.
    const wanted =
      projectSelect.value || context.selectedProject() || choices[0]?.id || '';
    projectSelect.setChoices(
      choices.map((p) => ({
        value: p.id,
        text: p.icon ? `${p.icon} ${p.name}` : p.name,
      })),
    );
    projectSelect.value = choices.some((p) => p.id === wanted)
      ? wanted
      : (choices[0]?.id ?? '');
    renderFolders();
  }

  function renderFolders(): void {
    worksAs.refresh();
    const project = currentProject();
    why = project ? noWorkFolderReason(project) : '';
    whyHint.textContent = why;
    whyHint.hidden = why === '';
    const folders = (project ? workFolders(project) : []).map((path) => ({
      path,
    }));
    const wanted = folderSelect.value;
    folderSelect.setChoices(
      folders.map((folder) => ({ value: folder.path, text: folder.path })),
    );
    if (folders.some((folder) => folder.path === wanted))
      folderSelect.value = wanted;
    folderField.hidden = folders.length < 2;
  }

  projectSelect.addEventListener('change', () => {
    // The user chose: the project asked for no longer holds the place.
    refused = undefined;
    worksAs.set();
    render();
  });

  return {
    fields: [
      field('Project', projectSelect),
      whyHint,
      folderField,
      field('Works as', worksAs.select),
    ],
    worksAs,
    get account() {
      return worksAs.select.value
        ? { identityId: worksAs.select.value }
        : currentProject();
    },
    get projectId() {
      return projectSelect.value;
    },
    get folder() {
      return folderField.hidden ? undefined : folderSelect.value;
    },
    get any() {
      return runnable().length > 0;
    },
    get ready() {
      return runnable().length > 0 && why === '';
    },
    get why() {
      return why;
    },
    render,
    pick(projectId, folder) {
      projectSelect.value = '';
      const asked = context.projects().find((p) => p.id === projectId);
      refused = asked && noWorkFolderReason(asked) !== '' ? asked : undefined;
      render();
      if (refused) {
        projectSelect.value = refused.id;
        renderFolders();
        return false;
      }
      const project = runnable().find((p) => p.id === projectId);
      if (!project) return false;
      projectSelect.value = projectId;
      renderFolders();
      if (folder === undefined) return true;
      if (folder === null) return workFolders(project).length === 1;
      folderSelect.value = folder;
      return folderSelect.value === folder;
    },
    onChange(listener) {
      projectSelect.addEventListener('change', listener);
      folderSelect.addEventListener('change', listener);
    },
  };
}

function worksAsPicker(project: () => Project | undefined) {
  const select = createPicker({ className: 'field new-run-identity' });
  function set(id = '') {
    const setup = identitySetup();
    const inherited = identityOf(project());
    const choices =
      setup?.identities.map(({ id, name }) => ({ value: id, text: name })) ??
      [];
    // Keep an unavailable choice visible. The host refuses it on submit.
    if (id && !choices.some((option) => option.value === id))
      choices.push({
        value: id,
        text: setup ? 'Identity removed — choose another' : 'Loading identity…',
      });
    select.setChoices([
      {
        value: '',
        text: inherited ? `${inherited.name} (project)` : 'Project identity',
      },
      ...choices,
    ]);
    select.value = id;
  }
  const refresh = () => set(select.value);
  onIdentities(refresh);
  return { select, set, refresh };
}

/** A labelled field of the new run form. */
export function field(text: string, control: HTMLElement): HTMLLabelElement {
  return el(
    'label',
    { className: 'new-run-field' },
    el('span', {}, text),
    control,
  );
}
