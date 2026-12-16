import type { AgentRun } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { gitLine, runBadge } from './run-text.ts';

const RUN = '00000000-0000-4000-8000-0000000000a1';

function makeRun(
  updatedAt: string,
  status: AgentRun['status'] = 'running',
): AgentRun {
  return {
    id: RUN,
    projectId: null,
    taskId: null,
    folder: '/work',
    title: 'Fix it',
    model: null,
    harness: 'claude',
    connection: 'claude',
    identity: null,
    git: null,
    permissionMode: 'acceptEdits',
    where: 'computer',
    cloudUrl: null,
    status,
    sessionId: null,
    error: null,
    costUsd: null,
    pending: [],
    branch: null,
    review: null,
    pullRequestUrl: null,
    pairedWith: null,
    told: null,
    toldDismissed: null,
    setup: null,
    limitResumesAt: null,
    limitWait: null,
    createdAt: '2026-12-09T10:00:00.000Z',
    updatedAt,
    endedAt: null,
  };
}

describe('runBadge', () => {
  it('shows where a stopped queued run’s work stands', () => {
    const run: AgentRun = {
      ...makeRun('2026-12-09T10:00:00.000Z'),
      branch: 'ariadne/x',
      review: 'pending',
    };
    expect(runBadge({ ...run, status: 'done' }).text).toBe('To review');
    expect(runBadge({ ...run, status: 'running' }).text).toBe('Working');
    expect(runBadge({ ...run, status: 'queued', review: null }).text).toBe(
      'Queued',
    );
    // Sent back to its cloud session, with earlier work still to review.
    expect(runBadge({ ...run, status: 'cloud', where: 'cloud' }).text).toBe(
      'Working in the cloud',
    );
  });
});

describe('gitLine', () => {
  it('names the Git author and GitHub account the run works as', () => {
    expect(
      gitLine({
        git: { author: 'Ada <ada@work.example>', github: 'ada-work' },
      }),
    ).toBe('Commits as Ada <ada@work.example> · GitHub ada-work');
    expect(gitLine({ git: { author: null, github: 'ada-work' } })).toBe(
      'GitHub ada-work',
    );
    expect(gitLine({ git: null })).toBeUndefined();
  });
});

describe('a run waiting for its plan', () => {
  const now = new Date('2026-12-16T12:00:00');

  it('says when it resumes, even when its work waits for review', () => {
    const run = {
      ...makeRun('2026-12-16T11:00:00.000Z', 'limited'),
      review: 'pending' as const,
      limitResumesAt: '2026-12-16T15:40:00',
    };
    expect(runBadge(run, now)).toEqual({
      text: expect.stringMatching(/^Waiting for limit · resumes today/),
      className: 'run-badge status-limited',
    });
  });

  it('says when the time is unknown or has passed', () => {
    const run = makeRun('2026-12-16T11:00:00.000Z', 'limited');
    expect(runBadge(run, now).text).toBe(
      'Waiting for limit · reset time unknown',
    );
    expect(
      runBadge({ ...run, limitResumesAt: '2026-12-16T11:59:00' }, now).text,
    ).toBe('Waiting for limit · resuming');
  });

  it('says when the host tries again, and that a reply waits', () => {
    const run = {
      ...makeRun('2026-12-16T11:00:00.000Z', 'limited'),
      limitWait: {
        retryAt: '2026-12-16T12:20:00',
        since: '2026-12-16T11:00:00.000Z',
        tries: 1,
        replyWaits: true,
      },
    };
    expect(runBadge(run, now).text).toMatch(
      /^Waiting for limit · reset time unknown · tries again today .+ · your reply waits$/,
    );
  });
});
