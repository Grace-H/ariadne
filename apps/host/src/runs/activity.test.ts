import { MAX_ACTIVITY_PAGES, type AgentRun } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import { ActorOrigin } from '../origins.ts';
import { RunActivities } from './activity.ts';

const PROJECT = '00000000-0000-4000-8000-0000000000a1';
const RUN = '00000000-0000-4000-8000-0000000000b1';
const OTHER = '00000000-0000-4000-8000-0000000000b2';
const page = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const run = (id: string, status: AgentRun['status']): AgentRun =>
  ({
    id,
    title: 'Write the rules',
    harness: 'claude',
    projectId: PROJECT,
    status,
    review: null,
  }) as AgentRun;

const byRun = (id: string) =>
  new ActorOrigin({ kind: 'agent', name: 'Claude Code', runId: id });

function activities() {
  const heard: number[] = [];
  const all = new RunActivities();
  all.onChange((list) => heard.push(list.length));
  return { all, heard };
}

describe('run activity', () => {
  it('lists a run while it works, on its project', () => {
    const { all } = activities();
    all.noteRun(run(RUN, 'running'));
    expect(all.list()).toEqual([
      {
        runId: RUN,
        title: 'Write the rules',
        harness: 'claude',
        projectId: PROJECT,
        pageIds: [],
      },
    ]);
  });

  it('marks the pages a working run changes, latest last', () => {
    const { all } = activities();
    all.noteRun(run(RUN, 'running'));
    for (const id of [page(1), page(2), page(1)])
      all.notePages({
        kind: 'update',
        id,
        update: new Uint8Array(),
        origin: byRun(RUN),
      });
    expect(all.list()[0]?.pageIds).toEqual([page(2), page(1)]);
  });

  it('ignores the user, other agents without a run and runs that are not working', () => {
    const { all, heard } = activities();
    all.noteRun(run(RUN, 'running'));
    heard.length = 0;
    const update = (origin: unknown) =>
      all.notePages({
        kind: 'update',
        id: page(1),
        update: new Uint8Array(),
        origin,
      });
    update(Symbol('window'));
    update(new ActorOrigin({ kind: 'user' }));
    update(new ActorOrigin({ kind: 'agent', name: null, runId: null }));
    update(byRun(OTHER));
    expect(heard).toEqual([]);
    expect(all.list()[0]?.pageIds).toEqual([]);
  });

  it('forgets a run and its pages once it stops or is removed', () => {
    const { all, heard } = activities();
    all.noteRun(run(RUN, 'running'));
    all.noteRun(run(OTHER, 'running'));
    all.notePages({
      kind: 'update',
      id: page(1),
      update: new Uint8Array(),
      origin: byRun(RUN),
    });
    all.noteRun(run(RUN, 'done'));
    all.noteRemoved(OTHER);
    expect(all.list()).toEqual([]);
    expect(heard.at(-1)).toBe(0);
    // A new run with the same id starts clean.
    all.noteRun(run(RUN, 'running'));
    expect(all.list()[0]?.pageIds).toEqual([]);
  });

  it('keeps only the latest pages of a run', () => {
    const { all } = activities();
    all.noteRun(run(RUN, 'running'));
    for (let n = 1; n <= MAX_ACTIVITY_PAGES + 5; n++)
      all.notePages({
        kind: 'update',
        id: page(n),
        update: new Uint8Array(),
        origin: byRun(RUN),
      });
    const ids = all.list()[0]?.pageIds ?? [];
    expect(ids).toHaveLength(MAX_ACTIVITY_PAGES);
    expect(ids.at(-1)).toBe(page(MAX_ACTIVITY_PAGES + 5));
    expect(ids).not.toContain(page(1));
  });

  it('tells listeners only when something changed', () => {
    const { all, heard } = activities();
    all.noteRun(run(RUN, 'running'));
    all.noteRun(run(RUN, 'running'));
    expect(heard).toEqual([1]);
  });
});
