import type { HostEvent, ProjectRepositoryStates } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { followRepositoryStates } from './follow-states.ts';
import { state } from './test-state.ts';

const ID = '00000000-0000-4000-a000-000000000001';
const answer = (
  branchStart: 'default' | 'current',
): ProjectRepositoryStates => ({
  projectId: ID,
  git: true,
  repositories: [state({ branchStart })],
});

function setup() {
  const heard: ((event: HostEvent) => void)[] = [];
  const call = vi.fn((method: string, params?: unknown) => {
    void params;
    return Promise.resolve(answer('default'));
  });
  const api = {
    call,
    onHostEvent: (listener: (event: HostEvent) => void) => {
      heard.push(listener);
      return () => {};
    },
    getHostState: () => new Promise(() => {}),
    onHostState: () => () => {},
  };
  const errors: unknown[] = [];
  const follower = followRepositoryStates(api as never, (e) => errors.push(e));
  return { follower, call, heard, errors };
}

describe('following repository states', () => {
  it('keeps what the host told per project and tells listeners', async () => {
    const t = setup();
    const told: ProjectRepositoryStates[] = [];
    t.follower.onChange((each) => told.push(each));
    expect(t.follower.get(ID)).toBeUndefined();
    await t.follower.load(ID);
    expect(t.follower.get(ID)).toEqual(answer('default'));
    expect(told).toHaveLength(1);
  });

  it('takes the host’s answer to Fetch and to a new branch start', async () => {
    const t = setup();
    t.call.mockResolvedValueOnce(answer('current'));
    await t.follower.setBranchStart(ID, '/code/game', 'current');
    expect(t.call).toHaveBeenCalledWith('repositories.setBranchStart', {
      projectId: ID,
      root: '/code/game',
      start: 'current',
    });
    expect(t.follower.get(ID)?.repositories[0]?.branchStart).toBe('current');
    await t.follower.fetch(ID, '/code/game');
    expect(t.call).toHaveBeenLastCalledWith('repositories.fetch', {
      projectId: ID,
      root: '/code/game',
    });
  });

  it('reads a project again when the host says it changed, but only one it follows', async () => {
    const t = setup();
    const event = {
      type: 'event',
      event: 'repositories.state',
      data: { projectId: ID },
    } as HostEvent;
    t.heard[0]!(event);
    expect(t.call).not.toHaveBeenCalled();
    await t.follower.load(ID);
    t.call.mockClear();
    t.heard[0]!(event);
    expect(t.call).toHaveBeenCalledWith('repositories.state', {
      projectId: ID,
    });
  });
});
