import { z } from 'zod';
import { NoParams } from './no-params.ts';

/**
 * Asking the user before an agent or the assistant removes something for
 * good (#1614). The tool that would remove it describes the target from what
 * the host knows, and waits for the user's own click in the app. Nothing the
 * model sends can answer it: only a client's `confirmations.answer` does.
 */

/** Longest title and detail of a question; the host writes both. */
export const MAX_CONFIRM_TEXT_CHARS = 600;

/** Most questions that wait at once; later ones are refused as unanswered. */
export const MAX_PENDING_CONFIRMATIONS = 20;

/** How long a question waits for the user before it counts as no answer. */
export const CONFIRM_WAIT_MS = 2 * 60_000;

/** One question that waits for the user's answer. */
export const Confirmation = z.object({
  id: z.string().min(1).max(100),
  /** The question: `Forget 12 visits to https://example.org?`. */
  title: z.string().max(MAX_CONFIRM_TEXT_CHARS),
  /** What is removed and that it cannot be undone. */
  detail: z.string().max(MAX_CONFIRM_TEXT_CHARS),
  /** The button that goes ahead: `Forget visits`. */
  action: z.string().max(80),
  /** Who asks: an agent run or the assistant, in words. */
  asker: z.string().max(200),
  askedAt: z.iso.datetime(),
});
export type Confirmation = z.infer<typeof Confirmation>;

export const ConfirmationMethods = {
  /** The questions that wait now, oldest first. */
  'confirmations.list': {
    params: NoParams,
    result: z.object({
      confirmations: z.array(Confirmation).max(MAX_PENDING_CONFIRMATIONS),
    }),
  },
  /**
   * The user's answer. False when the question no longer waited (answered
   * in another window, or it ran out of time).
   */
  'confirmations.answer': {
    params: z.object({ id: z.string().min(1).max(100), allow: z.boolean() }),
    result: z.object({ answered: z.boolean() }),
  },
} as const;

/** Events the host pushes about questions. */
export const ConfirmationEvents = [
  /** A question came, was answered or ran out of time: the new list. */
  z.object({
    type: z.literal('event'),
    event: z.literal('confirmations.changed'),
    data: z.object({
      confirmations: z.array(Confirmation).max(MAX_PENDING_CONFIRMATIONS),
    }),
  }),
] as const;
