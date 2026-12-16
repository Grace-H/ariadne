/**
 * The sidebar's head (#1217): the chosen project's tile and name, which open
 * its menu (switch project, settings, Edit sidebar, archive), and Search
 * (kept to that project) and New page as icons beside them.
 */
import { isArchived, type Project } from '@ariadne/contracts';
import { anyProject } from '../archived-projects.ts';
import { icon, setIcon } from '../icons.ts';
import { createMenuButton, type MenuChoice } from '../menu-button.ts';
import { paintTile } from '../rail/tile-look.ts';
import { $, type Shell } from '../shell.ts';

export interface SidebarHeadOptions {
  shell: Pick<
    Shell,
    'projects' | 'archivedProjects' | 'selectedProject' | 'connected'
  >;
  /** Chooses project `id`, or all projects when undefined. */
  switchProject(id: string | undefined): void;
  /** Opens Settings › Projects on `project`, at the Sidebar group or the name. */
  openSettings(project: Project, field: 'name'): void;
  /** Starts editing the sidebar of the chosen project. */
  editSidebar(): void;
  /** Archives or restores `project`, with Undo. */
  setArchived(project: Project, archived: boolean): void;
}

export interface SidebarHead {
  /** Shows the project chosen now. */
  render(): void;
}

type Choice = MenuChoice & { run(): void };

/** The words on the tile and the name for `project`, or for all projects. */
export function headLabel(project: Project | undefined): string {
  if (!project) return 'All projects';
  return isArchived(project) ? `${project.name} (archived)` : project.name;
}

/**
 * Names Search for where it looks: the chosen project, with Ctrl Shift F,
 * or everything, like Ctrl K, under All projects.
 */
function searchLabel(
  search: HTMLButtonElement,
  project: Project | undefined,
): void {
  if (project)
    setIcon(search, 'search', `Search ${project.name}`, 'Ctrl Shift F');
  else setIcon(search, 'search', 'Search everything', 'Ctrl K');
}

export function createSidebarHead(options: SidebarHeadOptions): SidebarHead {
  const { shell } = options;
  const menuButton = $<HTMLButtonElement>('#project-menu-button');
  const name = $('#sidebar-project');
  const tile = $('#sidebar-tile');
  const search = $<HTMLButtonElement>('#open-search');
  const newPage = $<HTMLButtonElement>('#new-page');
  setIcon(newPage, 'plus', 'New page', 'Ctrl N');

  function choices(): Choice[] {
    const project = anyProject(shell, shell.selectedProject);
    const switchTo = (id: string | undefined): Choice => ({
      label: id === undefined ? 'All projects' : labelOf(id),
      checked: shell.selectedProject === id,
      run: () => options.switchProject(id),
    });
    const labelOf = (id: string) =>
      shell.projects.find((p) => p.id === id)?.name ?? '';
    const list: Choice[] = [
      { ...switchTo(undefined), group: 'Switch project' },
      ...shell.projects.map((p) => switchTo(p.id)),
    ];
    if (!project || !shell.connected) return list;
    const archived = isArchived(project);
    return [
      ...list,
      {
        label: 'Project settings',
        separator: true,
        run: () => options.openSettings(project, 'name'),
      },
      {
        label: 'Edit sidebar',
        run: () => options.editSidebar(),
      },
      {
        label: archived ? 'Restore project' : 'Archive project',
        run: () => options.setArchived(project, !archived),
      },
    ];
  }

  createMenuButton({
    button: menuButton,
    menu: $('#project-menu'),
    choices,
    choose: (choice) => choice.run(),
    label: 'Project menu',
    floating: true,
  });

  function render(): void {
    const project = anyProject(shell, shell.selectedProject);
    name.textContent = headLabel(project);
    searchLabel(search, project);
    if (project) paintTile(tile, project);
    else {
      tile.className = 'sidebar-tile';
      delete tile.dataset['color'];
      tile.replaceChildren(icon('grid'));
    }
    tile.classList.add('sidebar-tile');
    menuButton.setAttribute(
      'aria-label',
      `${headLabel(project)}, project menu`,
    );
  }

  return { render };
}
