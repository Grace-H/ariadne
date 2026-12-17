import { chooseTaskTemplate } from './task-templates/choose.ts';
import type { RunsTarget } from './runs/runs-view.ts';
import type { TaskFocus } from './tasks/task-detail.ts';
import { addSampleCommand } from './sample/sample-command.ts';
import { $, type Shell } from './shell.ts';
import type { TodayKey } from './today/today-toggle.ts';
import type { CommandSource } from './commands/registry.ts';

export interface WindowCommandActions {
  /** Ctrl+J: the assistant panel beside a page, the Assistant view elsewhere. */
  toggleAssistant(): void;
  /** Shows the tasks, or task `id` with its title or comment box focused. */
  showTasks(id?: string, focus?: TaskFocus): void;
  showRuns(target?: RunsTarget): void;
  /** The task open in the task view, if any. */
  openTask(): string | undefined;
  /** The task view: its Today key, and its actions on the task with focus. */
  tasks: { today: TodayKey; commands: CommandSource };
}

/**
 * The palette commands for what the main window itself switches between:
 * the assistant (Ctrl+J), the tasks, a new task, a comment on the open task
 * and a new agent run. Views and
 * sidebar parts add their own commands where they are made.
 */
export function addWindowCommands(
  shell: Shell,
  {
    toggleAssistant,
    showTasks,
    showRuns,
    openTask,
    tasks: { today, commands },
  }: WindowCommandActions,
): void {
  const mainArea = $('main');
  const enabled = () => shell.connected;

  /**
   * Adds an untitled task to the chosen project and opens it to type its
   * title, unless the user went elsewhere meanwhile.
   */
  function newTask(): void {
    const opened = shell.opens.last();
    const view = mainArea.dataset.view;
    shell.run(
      shell.api
        .call('tasks.create', { projectId: shell.selectedProject ?? null })
        .then((task) => {
          const stayed = mainArea.dataset.view === view;
          if (stayed && !opened.stale()) {
            showTasks(task.id, 'title');
          }
        }),
    );
  }

  addSampleCommand(shell);
  shell.commands.addSource(() => (shell.connected ? commands() : []));
  shell.commands.add(
    {
      id: 'assistant.toggle',
      title: 'Ask the assistant',
      keywords: ['ai', 'chat', 'question', 'panel'],
      key: 'j',
      enabled,
      run: toggleAssistant,
    },
    {
      id: 'tasks.open',
      title: 'Open Tasks',
      keywords: ['go', 'show', 'view'],
      enabled,
      run: () => showTasks(),
    },
    {
      id: 'tasks.new',
      title: 'New task',
      keywords: ['create', 'add', 'todo'],
      enabled,
      run: newTask,
    },
    {
      id: 'tasks.fromTemplate',
      title: 'New task from template',
      keywords: ['create', 'add', 'checklist'],
      enabled,
      run: () =>
        chooseTaskTemplate({
          api: shell.api,
          selected: shell.selectedProject,
          created: (task) => showTasks(task.id, 'title'),
        }),
    },
    {
      id: 'tasks.comment',
      title: 'Comment on the task',
      keywords: ['reply', 'note', 'discuss', 'activity'],
      enabled: () => enabled() && openTask() !== undefined,
      run: () => {
        const id = openTask();
        if (id) showTasks(id, 'comment');
      },
    },
    {
      id: 'tasks.today',
      title: 'Add the task to Today, or remove it',
      keywords: ['plan', 'day', 'today', 'remove', 'ctrl+t'],
      // Upcoming has its own (`upcoming.today`) for the task it holds.
      enabled: () =>
        enabled() && today.ready() && mainArea.dataset.view !== 'upcoming',
      run: () => today.toggle(),
    },
    {
      id: 'runs.start',
      title: 'New agent run…',
      keywords: [
        'start',
        'works as',
        'identity',
        'claude',
        'codex',
        'gemini',
        'copilot',
      ],
      enabled,
      // Without a chosen project the form starts over, with no project picked.
      run: () => {
        const projectId = shell.selectedProject;
        showRuns({ start: projectId ? { projectId, prompt: '' } : null });
      },
    },
  );
}
