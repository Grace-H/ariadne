import {
  githubCopilot,
  isFolderConnection,
  RUN_HARNESSES,
  RunHarness,
  type Project,
  type RunModel,
} from '@ariadne/contracts';
import type { ProjectChoice } from './project-choice.ts';
import type { RunsContext } from './context.ts';
import { nameOf, onConnectionNames } from '../../connection-names.ts';
import { connectionIn, onIdentities } from '../../identities/identity-setup.ts';
import { el } from '../../dom.ts';
import { createPicker, type Picker } from '../../picker/picker.ts';
import { latestAnswer } from '../../latest-answer.ts';

export interface AgentChoice {
  /** Which agent runs: Claude Code, Codex or an ACP agent. */
  readonly harnessSelect: Picker;
  readonly modelSelect: Picker;
  /** How the chosen agent signs in, and how it differs from the others. */
  readonly hint: HTMLElement;
  readonly harness: RunHarness;
  /** The model picked; undefined for the agent's own default. */
  readonly model: string | undefined;
  /** Chooses an agent and model, as a schedule being edited has them. */
  set(harness: RunHarness, model: string | null): void;
  /** Called with the chosen agent's name whenever it changes. */
  onChange(listener: (name: string) => void): void;
  /** Loads the chosen agent's models. */
  load(): void;
  /** Names the agents again, after the project changed. */
  rename(): void;
  /** Drops answers on their way. */
  cancel(): void;
}

function agentNames(project: Project | undefined) {
  return RunHarness.options.map((value) => ({
    value,
    text: nameOf(connectionIn(project, value)),
  }));
}

/**
 * The choice of agent (harness) and model for a new run. Each agent is
 * named by the connection it signs in with: the one the identity of
 * the selected project picks (the default identity's when it gives none).
 */
export function createAgentChoice(
  context: RunsContext,
  choice: ProjectChoice,
  named?: (names: ReturnType<typeof agentNames>) => void,
): AgentChoice {
  const harnessSelect = createPicker({ className: 'field new-run-harness' });
  const project = () =>
    context.projects().find((p) => p.id === choice.projectId);
  const connection = () => connectionIn(project(), harness());
  // Each agent by its connection's name; what is picked stays.
  const nameAgents = () => {
    const names = agentNames(project());
    harnessSelect.setChoices(names);
    named?.(names);
    if (loaded && loaded !== connection()) changed();
    else showHint();
  };
  onConnectionNames(nameAgents);
  onIdentities(nameAgents);
  choice.onChange(nameAgents);
  const modelSelect = createPicker({ className: 'field new-run-model' });
  const hint = el('p', { className: 'hint new-run-agent-hint' });
  /** The host caches lists per connection. Refresh when the identity changes. */
  let loaded: string | undefined;
  /** Every load and change of agent asks anew. */
  const answers = latestAnswer();
  /** A list that came while the user was in the model choice. */
  let later: RunModel[] | undefined;
  /** A model set in code, kept as a choice even if the agent lists no such model. */
  let wanted: string | undefined;
  const listeners: ((name: string) => void)[] = [];

  const harness = () => RunHarness.parse(harnessSelect.value || 'claude');

  function showModels(models: readonly RunModel[]): void {
    // Not under the user's hand while they pick one.
    if (document.activeElement === modelSelect) {
      later = [...models];
      return;
    }
    later = undefined;
    // A schedule saved before Claude Code listed its models names one by
    // its alias (`opus`): show it as the model it stands for.
    if (wanted) wanted = listedAs(wanted, models);
    const picked = modelSelect.value || wanted;
    const listed = modelChoices(models, wanted);
    modelSelect.setChoices([{ value: '', text: 'Default' }, ...listed]);
    if (listed.some((choice) => choice.value === picked))
      modelSelect.value = picked ?? '';
  }

  function showHint(): void {
    hint.replaceChildren(
      ...(githubCopilot(connection())
        ? ['Copilot CLI uses the GitHub sign-in in Settings › Identities.']
        : hintParts(harness(), isFolderConnection(connection()))),
    );
  }

  function load(): void {
    const mine = answers.ask();
    const id = connection();
    // A new connection lists its own models; the model the user picked stays
    // while the list comes, and stays after it if the new list has it.
    loaded = id;
    context.api
      .call('runs.models', {
        harness: harness(),
        ...(isFolderConnection(id) ? { connection: id } : {}),
      })
      .then(
        ({ models }) => {
          if (mine.stale()) return;
          showModels(models);
        },
        () => {
          // Without a list the run uses the agent's default model.
        },
      );
  }

  function changed(): void {
    showHint();
    load();
    for (const listener of listeners) listener(RUN_HARNESSES[harness()].name);
  }

  function agentPicked(): void {
    wanted = undefined;
    modelSelect.value = '';
    changed();
  }

  nameAgents();
  harnessSelect.addEventListener('change', agentPicked);
  // The user's own pick, Default too, wins over the saved model.
  modelSelect.addEventListener('change', () => {
    wanted = undefined;
  });
  modelSelect.addEventListener('blur', () => {
    if (later) showModels(later);
  });
  showModels([]);

  return {
    harnessSelect,
    modelSelect,
    hint,
    get harness() {
      return harness();
    },
    get model() {
      return modelSelect.value || undefined;
    },
    set(chosen, model) {
      harnessSelect.value = chosen;
      wanted = model ?? undefined;
      modelSelect.value = '';
      changed();
    },
    onChange(listener) {
      listeners.push(listener);
    },
    load,
    rename: nameAgents,
    cancel() {
      loaded = undefined;
      later = undefined;
      answers.drop();
    },
  };
}

function modelChoices(models: readonly RunModel[], wanted: string | undefined) {
  const listed = models.map((model) => ({
    value: model.id,
    text: model.label,
  }));
  // A saved model the agent no longer lists stays, rather than quietly
  // becoming the default when the schedule is saved again.
  if (wanted && !models.some((model) => model.id === wanted))
    listed.push({ value: wanted, text: wanted });
  return listed;
}

/** How the chosen agent signs in, and how it differs from the others. */
function hintParts(harness: RunHarness, added: boolean): (string | Node)[] {
  const info = RUN_HARNESSES[harness];
  return [
    `Runs use the ${info.name} installed on this computer and your ${info.account}, never an API key. `,
    ...(added
      ? [
          'This connection signs in from a folder of its own; Settings › AI › Connections shows how.',
        ]
      : ['Sign in under Settings › Assistant and subscriptions.']),
    info.repliesMidTurn
      ? ''
      : ` ${info.speaker} reads a reply sent while it works once its current turn ends.`,
  ];
}

/**
 * `model` as `models` lists it: itself, or for a Claude alias saved by an
 * older version (`opus`), the listed model of that family
 * (`claude-opus-5-5`), which Claude Code resolves it to.
 */
export function listedAs(model: string, models: readonly RunModel[]): string {
  if (models.some((m) => m.id === model) || !/^[a-z]+$/.test(model))
    return model;
  return models.find((m) => m.id.startsWith(`claude-${model}-`))?.id ?? model;
}
