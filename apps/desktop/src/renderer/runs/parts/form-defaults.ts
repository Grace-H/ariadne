import type { ProjectRunDefaults } from '@ariadne/contracts';
import type { AgentChoice } from './agent-choice.ts';
import type { RunsContext } from './context.ts';
import type { ProjectChoice } from './project-choice.ts';

/** What the project's new runs begin with, or undefined when it sets none. */
export function projectRunDefaults(
  context: Pick<RunsContext, 'projects'>,
  projectId: string,
): ProjectRunDefaults | undefined {
  return (
    context.projects().find((project) => project.id === projectId)
      ?.runDefaults ?? undefined
  );
}

/**
 * Begins a form from the chosen project's defaults (#1083), once for each
 * project and each change of its defaults, so what the user then changes
 * for this run is not put back by the next redraw. It follows the form's
 * own project choice; `apply` is for the places that pick one in code.
 */
export function createFormDefaults(
  context: Pick<RunsContext, 'projects'>,
  {
    choice,
    agent,
    modeSelect,
  }: {
    choice: Pick<ProjectChoice, 'projectId' | 'onChange'>;
    agent: Pick<AgentChoice, 'set'>;
    modeSelect: { value: string };
  },
) {
  let appliedFor = '';
  const apply = (): void => {
    const defaults = projectRunDefaults(context, choice.projectId);
    const key = `${choice.projectId}\0${JSON.stringify(defaults)}`;
    if (key === appliedFor) return;
    appliedFor = key;
    if (!defaults) return;
    agent.set(defaults.harness, defaults.model);
    modeSelect.value = defaults.permissionMode;
  };
  choice.onChange(apply);
  return {
    /** Whether the project's runs join the queue unless started now. */
    queueFirst: () =>
      projectRunDefaults(context, choice.projectId)?.queue === true,
    apply,
  };
}
