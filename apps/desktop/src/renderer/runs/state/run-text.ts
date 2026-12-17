import {
  isRunLive,
  worksAs,
  RUN_HARNESSES,
  type AgentRun,
  type RunStatus,
} from '@ariadne/contracts';
import { nameOf } from '../../connection-names.ts';
import { resetWhen } from '../../usage/reset-time.ts';
import { outOf } from '../../connection-out.ts';

/** Words for a run's status, as the list and the run's header show it. */
const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  queued: 'Queued',
  running: 'Working',
  waiting: 'Needs your answer',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
  interrupted: 'Interrupted',
  limited: 'Waiting for limit',
  cloud: 'Working in the cloud',
};

/**
 * "Waiting for limit · resumes today 15:40", from when the host tries
 * again (#1052); "reset time unknown" when its tool gave none, and "your
 * reply waits" when one does.
 */
function limitedText(
  run: Pick<AgentRun, 'limitResumesAt' | 'limitWait'>,
  now: Date,
): string {
  const words = [RUN_STATUS_LABEL.limited];
  const retryAt = run.limitWait?.retryAt ?? run.limitResumesAt;
  if (run.limitResumesAt === null) words.push('reset time unknown');
  if (retryAt !== null)
    words.push(
      Date.parse(retryAt) <= now.getTime()
        ? 'resuming'
        : `${run.limitResumesAt === null ? 'tries again' : 'resumes'} ${resetWhen(retryAt, now)}`,
    );
  if (run.limitWait?.replyWaits) words.push('your reply waits');
  return words.join(' · ');
}

/**
 * The badge a run shows: its status, or where its work stands once a queued
 * run has stopped working.
 */
export function runBadge(
  run: AgentRun,
  now: Date = new Date(),
): { text: string; className: string } {
  // A run waiting for its plan says until when, whatever its review says.
  if (run.status === 'limited')
    return {
      text: limitedText(run, now),
      className: 'run-badge status-limited',
    };
  // A cloud run sent back to its session says so, though earlier work waits.
  if (
    run.review !== null &&
    run.status !== 'queued' &&
    run.status !== 'cloud' &&
    !isRunLive(run.status)
  )
    return {
      text: {
        pending: 'To review',
        accepted: 'Accepted',
        discarded: 'Discarded',
      }[run.review],
      className: `run-badge review-${run.review}`,
    };
  // A queued run whose plan is out waits its turn until it is back.
  const out = run.status === 'queued' ? outOf(run.connection, now) : undefined;
  if (out)
    return {
      text: `Queued · waits for ${nameOf(run.connection)}’s limit${out.until === null ? '' : ` · ${resetWhen(out.until, now)}`}`,
      className: 'run-badge status-queued',
    };
  return {
    text: RUN_STATUS_LABEL[run.status],
    className: `run-badge status-${run.status}`,
  };
}

/** The agent, folder, branch and cloud a run works with, as its header shows them. */
export function whereLine(
  run: Pick<AgentRun, 'connection' | 'model' | 'folder' | 'branch' | 'where'>,
): string {
  return [
    agentLabel(run),
    run.folder,
    ...(run.branch ? [`branch ${run.branch}`] : []),
    ...(run.where === 'cloud' ? ['in the cloud'] : []),
  ].join(' · ');
}

/** Who speaks for a run in its timeline and requests: Claude, Codex. */
export function speakerOf(run: Pick<AgentRun, 'harness'> | undefined): string {
  return RUN_HARNESSES[run?.harness ?? 'claude'].speaker;
}

/** The agent a run uses, with its model when one was picked. */
export function agentLabel(
  run: Pick<AgentRun, 'connection' | 'model'>,
): string {
  const name = nameOf(run.connection);
  return run.model ? `${name} (${run.model})` : name;
}

/**
 * Who a run works as, with the account it signs in to where the last
 * connection check said: `Works as Work · Claude Code · ada@work.example`.
 * A queued choice has no signed-in account until the run starts.
 */
export function identityLine(
  run: Pick<AgentRun, 'identity' | 'connection' | 'status'>,
  account: string | null | undefined,
): string | undefined {
  if (!run.identity) return undefined;
  const who = worksAs(run.identity);
  if (run.status === 'queued') return who;
  return [who, nameOf(run.connection), ...(account ? [account] : [])].join(
    ' · ',
  );
}

/**
 * Who a run's Git work is done as, where its identity says:
 * `Commits as Ada <ada@work.example> · GitHub ada-work`. Undefined where
 * the computer's own Git and GitHub are used.
 */
export function gitLine(run: Pick<AgentRun, 'git'>): string | undefined {
  if (!run.git) return undefined;
  const parts = [
    ...(run.git.author ? [`Commits as ${run.git.author}`] : []),
    ...(run.git.github ? [`GitHub ${run.git.github}`] : []),
  ];
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * Whether a failed run stopped because its tool is signed out (or signed
 * in the wrong way), which signing in fixes. Every harness says so in
 * words that name signing in.
 */
export function needsSignIn(run: Pick<AgentRun, 'status' | 'error'>): boolean {
  return run.status === 'failed' && /\bsign(ed)? ?in\b/i.test(run.error ?? '');
}

export { PERMISSION_MODE_LABEL } from '../../permission-mode-label.ts';
