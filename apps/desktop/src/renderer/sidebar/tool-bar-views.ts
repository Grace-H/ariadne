/**
 * The views a project's tool bar can hold (#1217), by the id its order is
 * saved with. A view that is a row of its own (`row`) lends its button; the
 * others are made here and call `open` from `ToolBarActions`.
 */
import type { IconName } from '../icons.ts';

export interface ToolBarViewSpec {
  /** Saved in the project's `sidebar.views`; never changes once shipped. */
  id: string;
  label: string;
  /** The id of the button that opens it, when another module made one. */
  row?: string;
  /** For a button made here: its icon. */
  icon?: IconName;
  /** Only a chosen project has it (its own pages, files and memory). */
  needsProject: boolean;
}

/** Views that open from a project's own parts, which the window passes in. */
export type OwnViewId = 'shared-files' | 'memory' | 'instructions';

/** The views in their usual order: the first seven are the bar. */
export const TOOL_BAR_VIEWS: readonly ToolBarViewSpec[] = [
  {
    id: 'project-home',
    label: 'Project home',
    row: 'open-project-home',
    needsProject: true,
  },
  { id: 'tasks', label: 'Tasks', row: 'open-tasks', needsProject: false },
  { id: 'today', label: 'Today', row: 'open-today', needsProject: false },
  {
    id: 'upcoming',
    label: 'Upcoming',
    row: 'open-upcoming',
    needsProject: false,
  },
  { id: 'runs', label: 'Agent runs', row: 'open-runs', needsProject: false },
  { id: 'chat', label: 'Assistant', row: 'open-chat', needsProject: false },
  {
    id: 'shared-files',
    label: 'Shared files',
    icon: 'sharedFiles',
    needsProject: true,
  },
  {
    id: 'memory',
    label: 'Memory',
    icon: 'memory',
    needsProject: true,
  },
  {
    id: 'instructions',
    label: 'Instructions',
    icon: 'instructions',
    needsProject: true,
  },
];
