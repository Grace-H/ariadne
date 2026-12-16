import type { RunStatus } from '@ariadne/contracts';
import { cap, MAX_ERROR_CHARS, thrownText } from '../records/text.ts';
import type { RunLimited } from './session-limit.ts';
import { INTERRUPTED_TEXT, LIMITED_TEXT } from './session-text.ts';

/** What `runOutcome` reads of a run whose agent has exited. */
export interface Ended {
  harness: { name: string };
  /** Set when the run was ended on purpose. */
  ending: 'stop' | 'shutdown' | undefined;
  /** Set when the last turn ended because the plan is out of usage. */
  limited: RunLimited | undefined;
  /** An error the agent reported, in words for the user. */
  error: string | undefined;
  handedOff: boolean;
  lastResult: { isError: boolean; text: string } | undefined;
}

/** How a run ended: its status, and what to say about it. */
export interface Outcome {
  status: RunStatus;
  error: string | null;
  note?: string;
  /** For `limited`: when the plan is back; null when unknown. */
  limitResumesAt?: string | null;
}

/** How a run ended once its agent exited. */
export function runOutcome(live: Ended, thrown: unknown): Outcome {
  const { name } = live.harness;
  if (live.ending === 'stop')
    return { status: 'stopped', error: null, note: 'Stopped.' };
  if (live.ending === 'shutdown')
    return { status: 'interrupted', error: null, note: INTERRUPTED_TEXT };
  // A plan out of usage is no failure: the run waits for it.
  if (live.limited && thrown === undefined)
    return {
      status: 'limited',
      error: null,
      note: LIMITED_TEXT,
      limitResumesAt: live.limited.resumesAt,
    };
  if (live.error) return { status: 'failed', error: live.error };
  if (thrown !== undefined)
    return {
      status: 'failed',
      error: cap(`${name} stopped: ${thrownText(thrown)}`, MAX_ERROR_CHARS),
    };
  if (live.handedOff) return { status: 'cloud', error: null };
  if (!live.lastResult)
    return { status: 'failed', error: `${name} ended without finishing.` };
  if (live.lastResult.isError)
    return {
      status: 'failed',
      error: cap(live.lastResult.text || `${name} failed.`, MAX_ERROR_CHARS),
    };
  return { status: 'done', error: null };
}
