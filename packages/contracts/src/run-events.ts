import { z } from 'zod';

export const RunId = z.uuid();
export type RunId = z.infer<typeof RunId>;

/** A note an agent saved to a project's memory (`agent-notes.ts`). */
export const AgentNoteId = z.uuid();
export type AgentNoteId = z.infer<typeof AgentNoteId>;

const EventBase = {
  /** Increases within a run; ask for events after one to catch up. */
  id: z.number().int().positive(),
  runId: RunId,
  at: z.iso.datetime(),
};

/** One thing that happened in a run, in order. */
export const RunEvent = z.discriminatedUnion('kind', [
  /** A prompt or reply from the user. */
  z.object({ ...EventBase, kind: z.literal('user'), text: z.string() }),
  /** Text the agent wrote. */
  z.object({ ...EventBase, kind: z.literal('text'), text: z.string() }),
  /** A tool call. `input` is JSON, shortened when long. */
  z.object({
    ...EventBase,
    kind: z.literal('tool'),
    toolUseId: z.string(),
    name: z.string(),
    input: z.string(),
  }),
  /** What a tool call returned, shortened when long. */
  z.object({
    ...EventBase,
    kind: z.literal('toolResult'),
    toolUseId: z.string(),
    text: z.string(),
    isError: z.boolean(),
  }),
  /** The agent asked for permission, or got an answer. */
  z.object({
    ...EventBase,
    kind: z.literal('permission'),
    requestId: z.uuid(),
    tool: z.string(),
    answer: z.enum(['asked', 'allowed', 'denied']),
  }),
  /** Something about the run itself: started, stopped, interrupted. */
  z.object({ ...EventBase, kind: z.literal('note'), text: z.string() }),
  /** The agent saved a note to the project's memory with `remember`. */
  z.object({
    ...EventBase,
    kind: z.literal('remembered'),
    noteId: AgentNoteId,
    text: z.string(),
  }),
  /**
   * The setup step before a queued run's agent starts (#1081): its command
   * running, then done or failed with the end of what it printed.
   */
  z.object({
    ...EventBase,
    kind: z.literal('setup'),
    command: z.string(),
    state: z.enum(['running', 'done', 'failed']),
    output: z.string(),
  }),
  /** The end of a turn, with the agent's summary or the error. */
  z.object({
    ...EventBase,
    kind: z.literal('result'),
    text: z.string(),
    isError: z.boolean(),
    turns: z.number().int().nonnegative(),
  }),
]);
export type RunEvent = z.infer<typeof RunEvent>;
