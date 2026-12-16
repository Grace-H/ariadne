import type { Shell } from './shell.ts';

export interface ProjectsChangedOptions {
  /** Loads the host's project list again. */
  load(): Promise<void>;
  /** Leaves project `id`, which was archived in another window. */
  leave(id: string): Promise<void>;
  /** The list is loaded: views that show projects draw again. */
  changed(): void;
}

/**
 * Follows changes to projects made in other windows and by agents: a burst
 * is loaded once. This window lives as long as the app, so the listener is
 * never removed.
 */
export function followProjectsChanged(
  shell: Pick<
    Shell,
    | 'api'
    | 'connected'
    | 'selectedProject'
    | 'projects'
    | 'archivedProjects'
    | 'run'
  >,
  { load, leave, changed }: ProjectsChangedOptions,
): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  shell.api.onHostEvent((event) => {
    if (event.event !== 'projects.changed') return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!shell.connected) return;
      const chosen = shell.selectedProject;
      const inUse = shell.projects.some((p) => p.id === chosen);
      shell.run(
        load().then(async () => {
          // Archived elsewhere: leave it, as the window that archived it does.
          if (
            chosen !== undefined &&
            inUse &&
            shell.selectedProject === chosen &&
            shell.archivedProjects.some((p) => p.id === chosen)
          )
            await leave(chosen);
          changed();
        }),
      );
    }, 100);
  });
}
