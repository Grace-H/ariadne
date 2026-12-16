import {
  RunHarness,
  STARTING_RUN_DEFAULTS,
  type Project,
  type ProjectRunDefaults,
  type RunModel,
} from '@ariadne/contracts';
import { connectionIn } from '../../identities/identity-setup.ts';
import { nameOf, onConnectionNames } from '../../connection-names.ts';
import { latestAnswerPer } from '../../latest-answer.ts';
import { createPicker } from '../../picker/picker.ts';
import type { ProjectSettingsGroup } from '../group.ts';
import { runDefaultRows } from './run-defaults-rows.ts';
import { settingRow } from '../setting-row.ts';

/** What the agent picker says for no defaults. */
const NONE = '';

/**
 * What a project's new runs begin with: the agent, its model, what it may
 * do without asking, and whether a run starts at once or joins the queue
 * (#1083). The new run form, new schedules and runs started from a task
 * all begin from these, and each can still be changed for one run.
 */
export const runDefaultsGroup: ProjectSettingsGroup = {
  id: 'run-defaults',
  title: 'Agents and runs',
  settings: [
    {
      label: 'Default agent',
      help: 'The agent new runs, schedules and runs from tasks start with in the project.',
      keywords: ['claude code', 'codex', 'gemini', 'copilot', 'harness', 'run'],
      anchor: 'project-settings-run-agent',
    },
    {
      label: 'Default model',
      help: 'The model the default agent uses.',
      keywords: ['opus', 'sonnet', 'run'],
      anchor: 'project-settings-run-model',
    },
    {
      label: 'Default permissions',
      help: 'What a new run may do without asking.',
      keywords: ['ask', 'plan', 'accept edits', 'run'],
      anchor: 'project-settings-run-permissions',
    },
    {
      label: 'Add new runs to the queue',
      help: 'Whether a new run waits in the queue, on a branch for review, instead of starting at once.',
      keywords: ['queue', 'branch', 'review', 'worktree'],
      anchor: 'project-settings-run-queue',
    },
  ],
  mount(context) {
    /** Each agent's models, once it listed some. */
    const lists = new Map<RunHarness, readonly RunModel[]>();
    const asks = latestAnswerPer<RunHarness>();

    function loadModels(harness: RunHarness): void {
      if (lists.has(harness)) return;
      const asked = asks.ask(harness);
      context.api.call('runs.models', { harness }).then(
        ({ models }) => {
          if (asked.stale() || models.length === 0) return;
          lists.set(harness, models);
          context.redraw();
        },
        () => {
          // Without a list the default model is all that is offered.
        },
      );
    }

    function draw(project: Project): Node[] {
      const defaults = project.runDefaults ?? null;
      const save = (next: ProjectRunDefaults | null) => {
        context
          .save(project.id, { runDefaults: next })
          .catch((error: unknown) => {
            context.onError(error);
            // The fields show what is stored again.
            context.redraw();
          });
      };
      const agent = createPicker({ className: 'field' });
      agent.id = 'project-settings-run-agent';
      agent.dataset['focusKey'] = `${project.id}:run-agent`;
      const names = () => {
        agent.setChoices([
          { value: NONE, text: 'None: start from the last choice' },
          ...RunHarness.options.map((harness) => ({
            value: harness,
            text: nameOf(connectionIn(project, harness)),
          })),
        ]);
        agent.value = defaults?.harness ?? NONE;
      };
      names();
      // Follows renamed connections until the field is redrawn away.
      const stop = onConnectionNames(() => {
        if (!agent.isConnected) stop();
        else names();
      });
      agent.addEventListener('change', () => {
        const harness = RunHarness.safeParse(agent.value);
        if (!harness.success) return save(null);
        // Another agent has other models: start from its default one.
        save({
          ...(defaults ?? STARTING_RUN_DEFAULTS),
          harness: harness.data,
          model: defaults?.harness === harness.data ? defaults.model : null,
        });
      });
      const rows = [
        settingRow(
          agent,
          'Default agent',
          'New runs, schedules and runs from tasks start with it. Each agent uses the account of the project’s identity, never an API key.',
        ),
      ];
      if (defaults) loadModels(defaults.harness);
      return [
        ...rows,
        ...runDefaultRows(
          project,
          defaults,
          lists.get(defaults?.harness ?? 'claude') ?? [],
          save,
        ),
      ];
    }

    return {
      draw,
      hide() {
        asks.drop();
        lists.clear();
      },
    };
  },
};
