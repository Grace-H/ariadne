import type { Project } from '@ariadne/contracts';
import type { Command } from './commands/registry.ts';
import type { Shell } from './shell.ts';
import { projectLabel } from './archived-projects.ts';

/**
 * Commands to switch to each project but `selected`, and to all of them when
 * one is chosen. `pick` takes a project's id, or `''` for all.
 */
export function switchCommands(
  projects: readonly Project[],
  selected: string | undefined,
  pick: (id: string) => void,
): Command[] {
  const all: Command = {
    id: 'project.all',
    title: 'Show all projects',
    keywords: ['switch', 'every'],
    run: () => pick(''),
  };
  return [
    ...(selected === undefined ? [] : [all]),
    ...projects
      .filter((project) => project.id !== selected)
      .map((project) => ({
        id: `project.${project.id}`,
        title: `Switch to project ${projectLabel(project)}`,
        run: () => pick(project.id),
      })),
  ];
}

/**
 * Commands to archive the chosen project, and to restore each archived one.
 */
export function archiveCommands(
  { projects, archivedProjects, selectedProject }: Shell,
  set: (project: Project, archived: boolean) => void,
): Command[] {
  const chosen = projects.find((p) => p.id === selectedProject);
  return [
    ...(chosen
      ? [
          {
            id: 'project.archive',
            title: `Archive project ${projectLabel(chosen)}`,
            keywords: ['finish', 'hide', 'done'],
            run: () => set(chosen, true),
          },
        ]
      : []),
    ...archivedProjects.map((project) => ({
      id: `project.restore.${project.id}`,
      title: `Restore project ${projectLabel({ ...project, archivedAt: null })}`,
      keywords: ['archived', 'unarchive', 'bring back'],
      run: () => set(project, false),
    })),
  ];
}

/** **Project settings** in Ctrl+K, while there is a project to set. */
export function projectSettingsCommand(
  shell: Pick<Shell, 'connected' | 'projects' | 'archivedProjects'>,
  open: () => void,
): Command {
  return {
    id: 'projects.settings',
    title: 'Project settings',
    keywords: [
      'edit project',
      'rename',
      'icon',
      'colour',
      'folders',
      'repository instructions',
      'model',
      'identity',
    ],
    enabled: () =>
      shell.connected &&
      shell.projects.length + shell.archivedProjects.length > 0,
    run: open,
  };
}

/**
 * **New project…** (the walk-through) and, while a project is chosen,
 * **Duplicate project**, in Ctrl+K.
 */
export function projectLifecycleCommands(
  shell: Pick<Shell, 'connected'>,
  actions: {
    newProject(opener: HTMLElement | null): void;
    duplicate(project: Project): Promise<void>;
  },
  chosen: () => Project | undefined,
  onError: (error: unknown) => void,
): Command[] {
  return [
    {
      id: 'projects.new',
      title: 'New project…',
      keywords: [
        'create',
        'add',
        'start',
        'clone',
        'repository',
        'github',
        'folder',
      ],
      enabled: () => shell.connected,
      run: () => actions.newProject(null),
    },
    {
      id: 'projects.duplicate',
      title: 'Duplicate project',
      keywords: ['copy', 'template', 'instructions', 'settings'],
      enabled: () => shell.connected && chosen() !== undefined,
      run: () => {
        const project = chosen();
        if (project) actions.duplicate(project).catch(onError);
      },
    },
  ];
}

export function addHomeCommands(
  shell: Shell,
  showHome: () => void,
  projectHome: { focusActivity(): void; addMilestone(): void },
) {
  shell.commands.add({
    id: 'projects.status',
    title: 'Change project status or post an update',
    keywords: ['goal', 'description', 'project home'],
    enabled: () => shell.connected && shell.selectedProject !== undefined,
    run: () => {
      showHome();
      document.getElementById('project-status')?.focus();
    },
  });
  shell.commands.add({
    id: 'projects.milestone',
    title: 'Add a milestone to this project',
    keywords: ['plan', 'date', 'deadline', 'target', 'release', 'project home'],
    enabled: () => shell.connected && shell.selectedProject !== undefined,
    run: () => {
      showHome();
      projectHome.addMilestone();
    },
  });
  shell.commands.add({
    id: 'projects.activity',
    title: 'Show project activity',
    keywords: ['progress', 'recent', 'changes', 'feed', 'home', 'history'],
    enabled: () => shell.connected && shell.selectedProject !== undefined,
    run: () => {
      showHome();
      projectHome.focusActivity();
    },
  });
}
