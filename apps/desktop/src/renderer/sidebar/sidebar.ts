/**
 * The sidebar's top (#1217): the project head and the tool bar of its
 * views, with how a change to the bar's order is saved. The window calls
 * `render` whenever the projects or the one chosen change.
 */
import {
  DEFAULT_SIDEBAR,
  type Project,
  type SidebarChange,
  type RunState,
  type SidebarSettings,
} from '@ariadne/contracts';
import { anyProject } from '../archived-projects.ts';
import { $, type Shell } from '../shell.ts';
import { mountAskBox } from './ask-box.ts';
import { createSidebarEdit } from './edit-mode.ts';
import { createSidebarHead } from './head.ts';
import { searchOf } from './search-of.ts';
import { addSearchCommand } from './search-command.ts';
import { askSearchEdit } from './search-edit.ts';
import { requestSearch } from '../search-request.ts';
import { showCutText } from './cut-text.ts';
import { createSidebarParts } from './parts.ts';
import { addResetCommand, createSidebarResize } from './resize.ts';
import type { PartActions } from './part-views.ts';
import { createToolBar } from './tool-bar.ts';
import type { OwnViewId } from './tool-bar-views.ts';

/** What the Agents part does in the runs view. */
interface SidebarRuns {
  /** Opens the form for a new run in project `projectId`. */
  start(projectId: string): void;
  open(id: string): void;
  /** Shows Agent runs with only the runs in `state` listed. */
  showState(state: RunState): void;
}

export interface SidebarOptions {
  /** Chooses a project, or all of them when undefined. */
  switchProject(id: string | undefined): void;
  /** Opens Settings › Projects on `project`, at its name or Sidebar group. */
  openSettings(project: Project, field: 'name' | 'sidebar' | 'folders'): void;
  setArchived(project: Project, archived: boolean): void;
  /** Shows a project as the host (or this window's own change) has it. */
  take(project: Project): void;
  /** Forgets answers still on their way about the project list. */
  drop(): void;
  /** Shows the saved task view `id` in the Tasks view. */
  showSavedView(id: string): void;
  runs: SidebarRuns;
  /**
   * Asks the assistant `text` about the chosen project, in its panel or its
   * view. False when it can't be asked now, such as with no host.
   */
  ask(text: string): boolean;
}

export interface Sidebar {
  render(): void;
}

/** The Ctrl+K command that opens each view that is a part of the project. */
const OWN_COMMANDS: Record<OwnViewId, string> = {
  'shared-files': 'projects.sharedFiles',
  memory: 'projects.memory',
  instructions: 'projects.instructions',
};

/** What pressing a row of a part does in this window. */
function partActions(
  shell: Shell,
  options: Pick<SidebarOptions, 'openSettings' | 'showSavedView' | 'runs'>,
  change: (project: Project, request: SidebarChange) => void,
): Omit<PartActions, 'retry'> {
  const current = () => anyProject(shell, shell.selectedProject);
  return {
    openTask: (id) => shell.showTasks(id),
    seeAll: (part) => {
      const project = current();
      if (project) requestSearch(...searchOf(project, part));
    },
    edit: (part) => {
      const opener =
        document.querySelector<HTMLElement>(
          `[data-focus-key="search:${part.id}:more"]`,
        ) ?? $('#project-menu-button');
      const project = current();
      if (!project) return;
      shell.run(
        askSearchEdit(part, opener).then((request) => {
          // Another project chosen meanwhile: nothing to change here.
          if (request && current()?.id === project.id) change(project, request);
        }),
      );
    },
    remove: (part) => {
      const project = current();
      if (!project) return;
      change(project, { action: 'remove', part: part.id });
      // The section is gone: the keyboard goes to the next control of the parts.
      queueMicrotask(() =>
        $('#sidebar-parts')
          .querySelector<HTMLElement>('button:not([disabled])')
          ?.focus(),
      );
    },
    openRuns: () => document.getElementById('open-runs')?.click(),
    openRunsIn: (state) => options.runs.showState(state),
    openRun: (id) => options.runs.open(id),
    startRun: (project) => options.runs.start(project.id),
    openNeedsYou: () => void shell.commands.run('view.needs-you'),
    openPage: (id) => shell.leaveForPage(id),
    openSavedView: (id) => {
      shell.showTasks();
      options.showSavedView(id);
    },
    openLink: (url) => shell.run(shell.api.openWebLink(url)),
    openFolders: (project) => options.openSettings(project, 'folders'),
    openFolder: (path) => shell.run(shell.api.openFolder(path)),
    copyPath: (path) =>
      shell.run(
        shell.api
          .copyText(path)
          .then(() => shell.showNotice('Copied the folder’s path.')),
      ),
  };
}

export function createSidebar(shell: Shell, options: SidebarOptions): Sidebar {
  showCutText($('#sidebar'));
  const head = createSidebarHead({
    shell,
    ...options,
    editSidebar: () => edit.start(),
  });
  /** Saves not answered yet: only the last answer is shown. */
  let saving = 0;

  /**
   * Shows a project whose sidebar changed: only the sidebar draws again,
   * not the page tree or the open view.
   */
  function showSidebar(project: Project): void {
    const put = (list: Project[]) =>
      list.map((p) => (p.id === project.id ? project : p));
    if (shell.projects.some((p) => p.id === project.id)) {
      options.drop();
      shell.projects = put(shell.projects);
    } else if (shell.archivedProjects.some((p) => p.id === project.id)) {
      options.drop();
      shell.archivedProjects = put(shell.archivedProjects);
    } else return options.take(project);
    sidebar.render();
  }

  /** Saves part of a project's sidebar, which shows at once. */
  function save(project: Project, changes: Partial<SidebarSettings>): void {
    const latest = anyProject(shell, project.id) ?? project;
    showSidebar({
      ...latest,
      sidebar: { ...DEFAULT_SIDEBAR, ...latest.sidebar, ...changes },
    });
    saving += 1;
    shell.run(
      shell.api
        .call('projects.update', { id: project.id, sidebar: changes })
        .then(
          (saved) => {
            // An older answer would put back what a newer save already moved.
            if (--saving === 0) showSidebar(saved);
          },
          (error: unknown) => {
            saving -= 1;
            // The order goes back to what it was, unless another save is
            // still out; the rest of the project stays as it is now.
            if (saving === 0) {
              const now = anyProject(shell, project.id) ?? latest;
              showSidebar({ ...now, sidebar: latest.sidebar });
            }
            throw error;
          },
        ),
    );
  }

  const toolBar = createToolBar({
    root: $('#tool-bar'),
    menu: $('#tool-more'),
    status: $('#tool-bar-status'),
    project: () => anyProject(shell, shell.selectedProject),
    saveOrder: (project, views) => save(project, { views }),
    openOwn: (id) => shell.commands.run(OWN_COMMANDS[id]),
  });

  const parts = createSidebarParts({
    shell,
    api: shell.api,
    root: $('#sidebar-parts'),
    actions: partActions(shell, options, (project, request) =>
      edit.change(project, request),
    ),
  });
  // The page tree drew again: a pinned page may have a new title.
  $('#sidebar-parts').addEventListener('tree-drawn', () => parts.render());

  const edit = createSidebarEdit({
    shell,
    save,
    openSettings: (project) => {
      edit.stop();
      options.openSettings(project, 'sidebar');
    },
  });

  const askBox = mountAskBox(shell, options.ask);

  const resize = createSidebarResize({
    handle: $('#sidebar-resizer'),
    sidebar: $('#sidebar'),
    project: () => anyProject(shell, shell.selectedProject),
    save: (project, width) => save(project, { width }),
  });

  shell.commands.add({
    id: 'sidebar.edit',
    title: 'Edit sidebar',
    keywords: [
      'tool bar',
      'toolbar',
      'icons',
      'views',
      'reorder',
      'tiles',
      'parts',
      'add',
      'hide',
    ],
    enabled: () =>
      shell.connected && anyProject(shell, shell.selectedProject) !== undefined,
    run: () => edit.start(),
  });

  shell.commands.add({
    id: 'sidebar.tiles',
    title: 'Show or hide words under the sidebar icons',
    keywords: ['tool bar', 'toolbar', 'tiles', 'labels', 'icons'],
    enabled: () =>
      shell.connected && anyProject(shell, shell.selectedProject) !== undefined,
    run: () => {
      const project = anyProject(shell, shell.selectedProject);
      if (project) save(project, { tiles: !(project.sidebar?.tiles ?? false) });
    },
  });

  addSearchCommand(shell, (project, request) => edit.change(project, request));

  addResetCommand(shell, resize);

  const sidebar: Sidebar = {
    render() {
      resize.render();
      head.render();
      toolBar.render();
      parts.render();
      askBox.render();
      edit.render();
    },
  };
  return sidebar;
}
