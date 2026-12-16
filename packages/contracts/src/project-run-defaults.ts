import { z } from 'zod';
import { RunHarness } from './connection-ids.ts';
import { ModelId } from './models.ts';

/*
 * What a project's new runs begin with (epic #896, #1083): the agent, its
 * model, what it may do without asking, and whether a run starts at once or
 * waits in the queue. The new run form, new schedules and runs started from
 * a task all begin from these; each can still be changed for one run.
 */

/**
 * What the agent may do without asking:
 * - `ask`: nothing that changes files or runs commands.
 * - `acceptEdits`: edit files in the folder; commands still ask.
 * - `plan`: only read and plan, never change anything.
 */
export const RunPermissionMode = z.enum(['ask', 'acceptEdits', 'plan']);
export type RunPermissionMode = z.infer<typeof RunPermissionMode>;

export const ProjectRunDefaults = z.object({
  harness: RunHarness,
  /** Null for the agent's own default model. */
  model: ModelId.nullable(),
  permissionMode: RunPermissionMode,
  /** Adds each run to the queue, to work on a new branch for review. */
  queue: z.boolean(),
});
export type ProjectRunDefaults = z.infer<typeof ProjectRunDefaults>;

/** What a project's defaults start from when its agent is first chosen. */
export const STARTING_RUN_DEFAULTS: ProjectRunDefaults = {
  harness: 'claude',
  model: null,
  permissionMode: 'acceptEdits',
  queue: false,
};
