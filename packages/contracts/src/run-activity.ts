import { z } from 'zod';
import { RunHarness } from './connection-ids.ts';
import { PageId } from './pages.ts';
import { ProjectId } from './projects.ts';
import { RunId } from './runs.ts';

/**
 * Where agents are at work (#1223), for the amber dots on tree rows, parts
 * and project tiles. One entry per run that is working now.
 */

/** Most pages one run is reported to touch: the latest ones. */
export const MAX_ACTIVITY_PAGES = 25;

export const RunActivity = z.object({
  runId: RunId,
  /** The run's name, for the tooltip. */
  title: z.string(),
  harness: RunHarness,
  /** The run's project: the dot sits on its tile and its Code part. Null for a run of no project. */
  projectId: ProjectId.nullable(),
  /**
   * The pages the run changed through Ariadne's tools while it worked, the
   * latest last. A run that edits files outside Ariadne names none.
   */
  pageIds: z.array(PageId).max(MAX_ACTIVITY_PAGES),
});
export type RunActivity = z.infer<typeof RunActivity>;

export const RunActivityMethods = {
  /** The runs at work now and what each touches; later changes arrive as `runs.activity`. */
  'runs.activity': {
    params: z.object({}).default({}),
    result: z.array(RunActivity),
  },
} as const;

export const RunActivityEvents = [
  /** What the working runs touch changed: every working run, in full. */
  z.object({
    type: z.literal('event'),
    event: z.literal('runs.activity'),
    data: z.object({ activity: z.array(RunActivity) }),
  }),
] as const;
