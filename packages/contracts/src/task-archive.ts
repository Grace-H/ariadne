import { z } from 'zod';
import { TaskId } from './tasks.ts';

export const ArchiveAfter = z.enum(['week', 'month', 'quarter', 'never']);
export type ArchiveAfter = z.infer<typeof ArchiveAfter>;

export const TaskArchiveMethods = {
  'tasks.archiveAfter': {
    params: z.object({}),
    result: ArchiveAfter,
  },
  'tasks.setArchiveAfter': {
    params: z.object({ after: ArchiveAfter }),
    result: ArchiveAfter,
  },
  'tasks.unarchive': {
    params: z.object({ id: TaskId }),
    result: z.boolean(),
  },
};

export const TaskArchiveEvents = [
  z.object({
    type: z.literal('event'),
    event: z.literal('tasks.archiveAfterChanged'),
    data: z.object({ after: ArchiveAfter }),
  }),
] as const;
