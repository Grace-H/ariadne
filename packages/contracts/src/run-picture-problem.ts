import type { RunHarness } from './connection-ids.ts';
import type { RunWhere } from './run-cloud.ts';
import { RUN_HARNESSES } from './runs.ts';

/** Why a run can't take pictures, or undefined when it can. */
export function runPictureProblem(
  harness: RunHarness,
  where: RunWhere,
  second?: RunHarness,
): string | undefined {
  if (where === 'cloud') return 'Cloud runs can’t take pictures.';
  for (const agent of [harness, second])
    if (agent && agent !== 'claude' && agent !== 'codex')
      return RUN_HARNESSES[agent].name + ' can’t take pictures.';
  return undefined;
}
