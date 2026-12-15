import { z } from 'zod';
import { RunId } from './runs.ts';

const ScriptName = z
  .string()
  .regex(/^(?:test|check|dev|start|serve)(?::[\w.-]+)*$/)
  .max(100);
export const ReviewScript = z.object({
  name: ScriptName,
  command: z.string().min(1).max(4096),
});
export type ReviewScript = z.infer<typeof ReviewScript>;

export const ReviewOutput = z.object({
  token: z.uuid(),
  name: ScriptName,
  output: z.string(),
  status: z.enum(['running', 'stopping', 'stopped', 'passed', 'failed']),
  message: z.string(),
});
export type ReviewOutput = z.infer<typeof ReviewOutput>;

export const ReviewCommandMethods = {
  'runs.commands': {
    params: z.object({ id: RunId }),
    result: z.object({
      scripts: z.array(ReviewScript),
      last: ReviewOutput.nullable(),
    }),
  },
  'runs.startCommand': {
    params: z.strictObject({ id: RunId, name: ScriptName }),
    result: ReviewOutput,
  },
  'runs.stopCommand': {
    params: z.strictObject({ id: RunId, token: z.uuid() }),
    result: ReviewOutput,
  },
} as const;

export const ReviewCommandEvent = z.object({
  type: z.literal('event'),
  event: z.literal('run.command'),
  data: z.object({ runId: RunId, last: ReviewOutput }),
});
