import { z } from 'zod';
import { FolderPath } from './projects.ts';
import { AgentRun, RunId } from './runs.ts';

/** What a run says when its saved folder is gone (RPC code `run_folder_missing`). */
export const MISSING_RUN_FOLDER = 'This run’s folder is gone';

/** A run whose folder moved or vanished: find it again, or remove the run. */
export const RunFolderMethods = {
  'runs.folderMissing': {
    params: z.object({ id: RunId }),
    result: z.boolean(),
  },
  'runs.findFolder': {
    params: z.object({ id: RunId, previous: FolderPath, folder: FolderPath }),
    result: AgentRun,
  },
  'runs.removeMissing': {
    params: z.object({ id: RunId, previous: FolderPath }),
    result: z.object({ removed: RunId }),
  },
};

/** Events the host pushes about runs that went. */
export const RunFolderEvents = [
  z.object({
    type: z.literal('event'),
    event: z.literal('runs.removed'),
    data: z.object({ id: RunId }),
  }),
];
