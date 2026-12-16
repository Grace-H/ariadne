/**
 * Edit sidebar (#1220): the sidebar's parts as a list you can arrange. Each
 * part has a grip to drag it by (Alt and the arrow keys move it from the
 * keyboard), a switch that shows or hides it and a button that takes it out.
 * **Add to sidebar** lists every part, and **Reset** starts again from a kind.
 * Every change is saved at once and says so with an Undo; Done and Esc leave.
 * The tool bar's icons stay draggable above the list, and its words-under-the-
 * icons setting is the first row.
 */
import type {
  Project,
  SavedView,
  SidebarChange,
  SidebarSettings,
} from '@ariadne/contracts';
import { anyProject } from '../archived-projects.ts';
import { keepingFocus } from '../dom.ts';
import { $, type Shell } from '../shell.ts';
import { createEditChanges } from './edit-changes.ts';
import { wireEditKeys } from './edit-keys.ts';
import { wireEditMenus } from './edit-menus.ts';
import { buildEditPanel } from './edit-panel.ts';
import { createPartRows, drawToolBarRow } from './edit-rows.ts';
import { factsFor } from './part-edit.ts';

export interface SidebarEditOptions {
  shell: Shell;
  /** Saves part of a project's sidebar; it shows at once. */
  save(project: Project, changes: Partial<SidebarSettings>): void;
  /** Opens Settings › Projects on the Sidebar group. */
  openSettings(project: Project): void;
}

export interface SidebarEdit {
  /** Whether the sidebar shows its edit mode. */
  readonly editing: boolean;
  /** Starts editing the chosen project's sidebar. */
  start(): void;
  /** Leaves edit mode; the keyboard goes back to the project menu. */
  stop(): void;
  /** Shows the project as it is now: ends the mode for another project. */
  render(): void;
  /** Makes one change to a project's parts, with an Undo; false for a refusal. */
  change(project: Project, request: SidebarChange): boolean;
}

export function createSidebarEdit({
  shell,
  save,
  openSettings,
}: SidebarEditOptions): SidebarEdit {
  const sidebar = $('#sidebar');
  const parts = $('#sidebar-parts');
  const panel = $('#sidebar-edit');
  let editing = false;
  let editedProject: string | undefined;
  let views: readonly SavedView[] = [];
  const current = () => anyProject(shell, shell.selectedProject);
  const view = buildEditPanel(panel, {
    stop: () => stop(),
    settings: () => {
      const project = current();
      if (project) openSettings(project);
    },
  });
  const say = (text: string) => {
    view.status.textContent = '';
    // A changed text is read; the same sentence twice needs a nudge.
    queueMicrotask(() => (view.status.textContent = text));
  };
  const focus = (key: string) =>
    queueMicrotask(() =>
      panel
        .querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)
        ?.focus(),
    );
  const changes = createEditChanges({
    current,
    facts: (project) => factsFor(project, shell.pages, views),
    save,
    showNotice: shell.showNotice,
    say,
    focus,
  });
  const rows = createPartRows({
    list: view.list,
    pages: (project) => factsFor(project, shell.pages, views).pages,
    views: () => views,
    change: changes.change,
    focusFallback: () => view.addButton.focus(),
  });

  function draw(project: Project): void {
    keepingFocus(panel, () => {
      drawToolBarRow(view.tilesRow, project, changes);
      rows.draw(project);
    });
  }

  wireEditMenus({
    shell,
    view,
    current,
    changes,
    setViews: (next) => (views = next),
  });

  function start(): void {
    const project = current();
    if (!project || !shell.connected) return;
    if (editing) return view.heading.focus();
    editing = true;
    editedProject = project.id;
    changes.clear();
    parts.hidden = true;
    panel.hidden = false;
    sidebar.dataset['editing'] = 'true';
    shell.run(
      shell.api.call('savedViews.list').then((answer) => {
        views = answer;
        const now = current();
        if (editing && now) draw(now);
      }),
    );
    draw(project);
    view.heading.focus();
  }

  function stop(): void {
    if (!editing) return;
    editing = false;
    editedProject = undefined;
    panel.hidden = true;
    parts.hidden = false;
    delete sidebar.dataset['editing'];
    changes.clear();
    $('#project-menu-button').focus();
    // The window draws the parts again for what changed meanwhile.
    parts.dispatchEvent(new Event('tree-drawn'));
  }

  wireEditKeys({
    shell,
    panel,
    current,
    editing: () => editing,
    start,
    stop,
    undo: changes.undoLast,
  });

  return {
    get editing() {
      return editing;
    },
    start,
    stop,
    change: (project, request) => changes.change(project, request),
    render() {
      if (!editing) return;
      const project = current();
      // Another project, or one that is gone: nothing left to edit.
      if (!project || project.id !== editedProject) return stop();
      if (!rows.dragging()) draw(project);
    },
  };
}
