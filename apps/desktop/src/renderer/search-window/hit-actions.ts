import {
  CONVERSATION_LINK_PREFIX,
  MESSAGE_LINK_PREFIX,
  RUN_LINK_PREFIX,
  TASK_LINK_PREFIX,
  TASK_PRIORITIES,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  type BulkTaskChange,
  type ShortcutKind,
  type ShortcutTarget,
} from '@ariadne/contracts';
import type { PaletteHit } from '../palette-hits.ts';
import type { Shell } from '../shell.ts';
import { PRIORITY_LABELS } from '../tasks/task-fields.ts';
import type { ResultAction } from './result-actions.ts';

/** What the actions on a result need from the window. */
export interface HitActionDeps {
  shell: Pick<Shell, 'api' | 'showNotice' | 'showError' | 'run' | 'projects'>;
  /** Favourites, which the sidebar shows. */
  stars: {
    isStarred(target: ShortcutTarget): boolean;
    toggle(target: ShortcutTarget): Promise<void>;
  };
}

/** Sends `text` to the clipboard and says so. */
function copy(
  { shell }: HitActionDeps,
  label: string,
  text: string,
  said: string,
): ResultAction {
  return {
    label,
    run: async () => {
      await shell.api.copyText(text);
      shell.showNotice(said);
    },
  };
}

/** Adds the result to Favourites, or takes it out, as its own star does. */
function star(
  { stars }: HitActionDeps,
  kind: ShortcutKind,
  id: string,
): ResultAction {
  const on = stars.isStarred({ kind, id });
  return {
    label: on ? 'Remove from favourites' : 'Add to favourites',
    run: () => stars.toggle({ kind, id }),
  };
}

/** A confirming second level, for what can't be undone. */
function confirm(label: string, run: () => Promise<void>): ResultAction {
  return {
    label,
    danger: true,
    separator: true,
    more: () => [{ label, danger: true, run }, { label: 'Cancel' }],
  };
}

/** A task's actions: the same changes its list makes, each with Undo. */
function taskActions(deps: HitActionDeps, hit: PaletteHit): ResultAction[] {
  const { shell } = deps;
  const { api } = shell;
  const name = hit.key ?? 'The task';
  /** One change to the task, which the notice's Undo takes back. */
  const change = (what: BulkTaskChange, said: string) => async () => {
    const { undo } = await api.call('tasks.changeMany', {
      ids: [hit.id],
      change: what,
    });
    shell.showNotice(
      said,
      undo
        ? {
            label: 'Undo',
            run: () => shell.run(api.call('tasks.undoMany', { undo })),
          }
        : undefined,
    );
  };
  const done = hit.status === 'done';
  const statuses = TASK_STATUSES.filter((status) => status !== hit.status);
  const projects = shell.projects.filter((project) => !project.archivedAt);
  return [
    done
      ? {
          label: 'Reopen',
          run: change(
            { field: 'status', status: 'todo' },
            `${name} is to do again.`,
          ),
        }
      : {
          label: 'Mark done',
          run: change({ field: 'status', status: 'done' }, `${name} is done.`),
        },
    {
      label: 'Set status…',
      more: () =>
        statuses.map((status) => ({
          label: TASK_STATUS_LABELS[status],
          run: change(
            { field: 'status', status },
            `${name} is ${TASK_STATUS_LABELS[status].toLowerCase()}.`,
          ),
        })),
    },
    {
      label: 'Set priority…',
      more: () =>
        TASK_PRIORITIES.map((priority) => ({
          label: PRIORITY_LABELS[priority],
          run: change(
            { field: 'priority', priority },
            `${name}: ${PRIORITY_LABELS[priority].toLowerCase()}.`,
          ),
        })),
    },
    {
      label: 'Move to project…',
      more: () => [
        ...projects.map((project) => ({
          label: project.name,
          run: change(
            { field: 'project', projectId: project.id },
            `Moved ${name} to ${project.name}.`,
          ),
        })),
        {
          label: 'No project',
          separator: projects.length > 0,
          run: change(
            { field: 'project', projectId: null },
            `Took ${name} out of its project.`,
          ),
        },
      ],
    },
    { ...star(deps, 'task', hit.id), separator: true },
    copy(deps, 'Copy link', TASK_LINK_PREFIX + hit.id, 'Task link copied.'),
    {
      label: 'Move to trash',
      separator: true,
      danger: true,
      run: async () => {
        const { trashed } = await api.call('tasks.deleteMany', {
          ids: [hit.id],
        });
        shell.showNotice(`Moved ${name} to the trash.`, {
          label: 'Undo',
          run: () => shell.run(api.call('tasks.untrash', { ids: trashed })),
        });
      },
    },
  ];
}

/** A conversation's actions: the ones its header and list have. */
function chatActions(deps: HitActionDeps, hit: PaletteHit): ResultAction[] {
  const { shell } = deps;
  const { api } = shell;
  const projects = shell.projects.filter((project) => !project.archivedAt);
  const move = (projectId: string | null, said: string) => async () => {
    await api.call('conversations.move', { id: hit.id, projectId });
    shell.showNotice(said);
  };
  return [
    star(deps, 'conversation', hit.id),
    {
      label: 'Move to project…',
      more: () => [
        ...projects.map((project) => ({
          label: project.name,
          run: move(project.id, `Moved the chat to ${project.name}.`),
        })),
        {
          label: 'No project',
          separator: projects.length > 0,
          run: move(null, 'Took the chat out of its project.'),
        },
      ],
    },
    copy(
      deps,
      'Copy link',
      CONVERSATION_LINK_PREFIX + hit.id,
      'Chat link copied.',
    ),
    confirm('Delete for good', async () => {
      await api.call('conversations.delete', { id: hit.id });
      shell.showNotice('Deleted the chat.');
    }),
  ];
}

/** An open tab's actions: close it (in this window), copy its address. */
function tabActions(deps: HitActionDeps, hit: PaletteHit): ResultAction[] {
  const { shell } = deps;
  const actions: ResultAction[] = [];
  if (hit.url)
    actions.push(copy(deps, 'Copy address', hit.url, 'Address copied.'));
  // Another window's tab can only be shown from here, not closed.
  if (!hit.otherTab)
    actions.push({
      label: 'Close tab',
      separator: actions.length > 0,
      danger: true,
      run: async () => {
        await shell.api.browserAction({ type: 'close', id: hit.id });
        shell.showNotice(
          `Closed “${hit.title || 'the tab'}”. Open a new tab in the Browser to find it under recently closed.`,
        );
      },
    });
  return actions;
}

/**
 * What can be done to a result besides what features offer for it (the
 * pages' menu is theirs), by kind. Each runs the host method the item's own
 * menu runs, so agents can do the same through their tools.
 */
export function hitActions(
  deps: HitActionDeps,
  hit: PaletteHit,
): ResultAction[] {
  switch (hit.kind) {
    case 'task':
      return taskActions(deps, hit);
    case 'chat':
      return chatActions(deps, hit);
    case 'run':
      return [
        copy(deps, 'Copy link', RUN_LINK_PREFIX + hit.id, 'Run link copied.'),
      ];
    case 'mail':
      return [
        copy(
          deps,
          'Copy link',
          MESSAGE_LINK_PREFIX + hit.id,
          'Message link copied.',
        ),
      ];
    case 'tab':
      return tabActions(deps, hit);
    case 'site':
      return hit.url
        ? [copy(deps, 'Copy address', hit.url, 'Address copied.')]
        : [];
    case 'file':
      return hit.path
        ? [copy(deps, 'Copy path', hit.path, 'Path copied.')]
        : [];
    default:
      return [];
  }
}
