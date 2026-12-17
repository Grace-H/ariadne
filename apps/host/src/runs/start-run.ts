import {
  runPictureProblem,
  type RunPicture,
  type RunHarness,
  type RunPermissionMode,
  type RunWhere,
} from '@ariadne/contracts';
import type { agentRuns } from '../db/schema.ts';
import { branchName } from '../git.ts';
import type { CloudBase } from './cloud/readiness.ts';
import { RunError } from './run-error.ts';
import { runTitle } from './records/text.ts';

export interface RunInput {
  prompt: string;
  pictures?: RunPicture[] | undefined;
}

/** Refuses what a run can't do, before any work is done for it. */
export function checkStart(params: StartRun): void {
  if (params.alsoRun && !params.queue)
    throw new RunError('Only queued runs can run on two agents');
  if (params.pictures?.length) {
    const problem = runPictureProblem(
      params.harness ?? 'claude',
      params.where ?? 'computer',
      params.alsoRun?.harness,
    );
    if (problem) throw new RunError(problem);
  }
}

/** What starting a run asks for. */
export interface StartRun extends RunInput {
  projectId: string;
  identityId?: string | undefined;
  folder?: string | undefined;
  taskId?: string | undefined;
  harness?: RunHarness | undefined;
  model?: string | undefined;
  permissionMode: RunPermissionMode;
  /** Wait in the queue and work on a new branch in its own worktree. */
  queue?: boolean | undefined;
  /** Queue the same prompt for a second agent too, as a pair to compare. */
  alsoRun?: { harness: RunHarness; model?: string | undefined } | undefined;
  /** Works in a cloud session instead of on this computer. */
  where?: RunWhere | undefined;
}

/** What the start worked out for a new run: where, and with what. */
export interface RunMade {
  folder: string;
  pairedWith: string | null;
  cloudBase?: CloudBase | undefined;
}

/** The stored row of a new run, queued or about to start, maybe one of a pair. */
export function newRunRow(
  id: string,
  params: StartRun,
  { folder, pairedWith, cloudBase }: RunMade,
  at: Date,
): typeof agentRuns.$inferInsert {
  const now = at.toISOString();
  const title = runTitle(params.prompt);
  return {
    id,
    projectId: params.projectId,
    chosenIdentityId: params.identityId ?? null,
    taskId: params.taskId ?? null,
    folder,
    title,
    harness: params.harness ?? 'claude',
    // A cloud session picks its own model, on claude.ai or Codex Cloud.
    model: params.where === 'cloud' ? null : (params.model ?? null),
    where: params.where ?? 'computer',
    permissionMode: params.permissionMode,
    status: params.queue ? 'queued' : 'running',
    pairedWith,
    createdAt: now,
    updatedAt: now,
    // Where a cloud run's work is compared from once it comes back.
    baseCommit: cloudBase?.head ?? null,
    baseBranch: cloudBase?.branch ?? null,
    ...(params.queue
      ? {
          branch: branchName(title, id),
          queuedPrompt: params.prompt,
          queuedAt: now,
        }
      : {}),
  };
}
