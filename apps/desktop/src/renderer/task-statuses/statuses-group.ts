import {
  STATUS_KINDS,
  type Project,
  type ProjectTaskStatus,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { latestAnswerPer } from '../latest-answer.ts';
import type { ProjectSettingsGroup } from '../project-settings/group.ts';
import { builtInStatuses, statusGroup } from './statuses-groups.ts';
import type { RowEnv } from './statuses-rows.ts';

/**
 * Settings › Projects › Statuses (#1035): the statuses a project's tasks can
 * be in, in groups (Backlog, Unstarted, Started, Completed, Cancelled) that
 * say what a status means to done and overdue. A project starts with the
 * built-in To do, Doing and Done; **Customise statuses** makes them its own
 * to add, rename, recolour, reorder and remove, and removing one asks where
 * its tasks go, with Undo.
 */
export const statusesGroup: ProjectSettingsGroup = {
  id: 'statuses',
  title: 'Task statuses',
  settings: [
    {
      label: 'Task statuses',
      help: 'The statuses this project’s tasks can be in: add, rename, recolour, reorder and remove them.',
      keywords: [
        'status',
        'statuses',
        'workflow',
        'backlog',
        'started',
        'completed',
        'cancelled',
        'column',
        'board',
      ],
      anchor: 'project-settings-statuses',
    },
  ],
  mount(context) {
    /** The statuses the host has stored per project; absent while loading. */
    const known = new Map<string, ProjectTaskStatus[]>();
    const failed = new Set<string>();
    /** The status being removed, with where its tasks go. */
    let removing: { id: string; moveTo: string } | undefined;
    const answers = latestAnswerPer<string>();
    const loading = new Set<string>();
    let open = false;

    function load(projectId: string): void {
      const asked = answers.ask(projectId);
      loading.add(projectId);
      context.api
        .call('taskStatuses.list', { projectId })
        .then((list) => {
          if (asked.stale()) return;
          loading.delete(projectId);
          failed.delete(projectId);
          if (JSON.stringify(known.get(projectId)) === JSON.stringify(list))
            return;
          known.set(projectId, list);
          context.redraw();
        })
        .catch((error: unknown) => {
          if (asked.stale()) return;
          loading.delete(projectId);
          failed.add(projectId);
          context.onError(error);
          context.redraw();
        });
    }

    /** Runs a change of `projectId`'s statuses and shows the answer. */
    async function change<T>(
      projectId: string,
      run: () => Promise<T>,
    ): Promise<T | undefined> {
      answers.drop(projectId);
      try {
        const result = await run();
        known.delete(projectId);
        load(projectId);
        return result;
      } catch (error) {
        context.onError(error);
        load(projectId);
        return undefined;
      }
    }

    context.api.onHostEvent((event) => {
      if (!open || event.event !== 'tasks.changed') return;
      for (const projectId of known.keys()) load(projectId);
    });

    function draw(project: Project): Node[] {
      const list = known.get(project.id);
      const intro = el('p', {
        className: 'settings-intro',
        textContent:
          'The statuses this project’s tasks can be in. Each group says what its statuses mean: Backlog and Unstarted count as not started, Completed and Cancelled as done.',
      });
      if (failed.has(project.id) && list === undefined) {
        return [
          intro,
          el('p', {
            className: 'hint',
            textContent: 'Could not load the statuses.',
          }),
          retry(project.id),
        ];
      }
      if (list === undefined) {
        if (!loading.has(project.id)) load(project.id);
        return [
          intro,
          el('p', { className: 'hint', textContent: 'Loading statuses…' }),
        ];
      }
      const here = env(project, list);
      if (list.length === 0) return [intro, ...builtInStatuses(here)];
      return [intro, ...STATUS_KINDS.map((kind) => statusGroup(here, kind))];
    }

    function retry(projectId: string): HTMLButtonElement {
      const b = button('Try again', () => {
        failed.delete(projectId);
        load(projectId);
      });
      b.dataset['focusKey'] = 'statuses:retry';
      return b;
    }

    /** What a row of `project`'s statuses works with. */
    function env(project: Project, all: readonly ProjectTaskStatus[]): RowEnv {
      return {
        context,
        project,
        all,
        change: (run) => change(project.id, run),
        get removing() {
          return removing;
        },
        set removing(next) {
          removing = next;
        },
      };
    }

    return {
      draw,
      show() {
        open = true;
        known.clear();
        failed.clear();
        loading.clear();
        removing = undefined;
      },
      hide() {
        open = false;
        answers.drop();
        loading.clear();
        removing = undefined;
      },
    };
  },
};
