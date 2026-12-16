import {
  MAX_SIDEBAR_WAITING,
  runState,
  type AgentRun,
  type RunState,
} from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type OpenedDatabase } from '../../db/index.ts';
import { projects } from '../../db/schema.ts';
import { RunRecords } from './records.ts';
import { summarizeRuns } from './summary.ts';

const GAME = '00000000-0000-4000-8000-0000000000a1';
const BOOK = '00000000-0000-4000-8000-0000000000a2';

/** What a waiting run asks, as the sessions keep it. */
const pendingOf = () => [
  {
    requestId: '00000000-0000-4000-8000-00000000aaaa',
    tool: 'Bash',
    input: '{}',
    at: '2026-12-10T00:00:00.000Z',
  },
];

let database: OpenedDatabase;
let records: RunRecords;
let n = 0;

beforeEach(() => {
  database = openDatabase(':memory:');
  for (const [index, id] of [GAME, BOOK].entries())
    database.db
      .insert(projects)
      .values({
        id,
        name: id,
        position: index,
        createdAt: '2026-12-10T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
      })
      .run();
  records = new RunRecords({
    db: database.db,
    now: () => new Date('2026-12-10T12:00:00.000Z'),
    pendingOf,
  });
});

afterEach(() => database.close());

/** Stores a run of `projectId`; `updated` is minutes after midnight. */
function store(
  title: string,
  status: AgentRun['status'],
  {
    projectId = GAME,
    updated = 0,
    review = null,
  }: {
    projectId?: string;
    updated?: number;
    review?: AgentRun['review'];
  } = {},
): void {
  n += 1;
  const at = (minutes: number) =>
    new Date(Date.UTC(2026, 11, 10, 0, minutes)).toISOString();
  records.insert({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    projectId,
    folder: '/work/game',
    title,
    permissionMode: 'acceptEdits',
    status,
    review,
    createdAt: at(0),
    updatedAt: at(updated),
  });
}

describe('summarizeRuns', () => {
  const summary = (projectId?: string) =>
    summarizeRuns(database.db, pendingOf, projectId);

  it('counts the runs in each state the runs list filters by', () => {
    store('a', 'running');
    store('b', 'cloud');
    store('c', 'waiting');
    store('d', 'done', { review: 'pending' });
    store('e', 'done', { review: 'accepted' });
    store('f', 'stopped');
    store('g', 'failed');
    store('h', 'interrupted');
    store('i', 'queued');

    const { counts, waitingTotal } = summary();
    expect(counts).toEqual({
      working: 2,
      waiting: 1,
      limit: 0,
      review: 1,
      queued: 1,
      done: 2,
      failed: 2,
    });
    expect(waitingTotal).toBe(2);
  });

  it('names the runs that wait: questions first, then the longest waiting', () => {
    store('review, old', 'done', { review: 'pending', updated: 10 });
    store('asks, late', 'waiting', { updated: 90 });
    store('review, new', 'done', { review: 'pending', updated: 50 });
    store('asks, early', 'waiting', { updated: 30 });
    store('working', 'running', { review: 'pending' });
    store('failed', 'failed');

    const { waiting } = summary();
    expect(waiting.map((run) => run.title)).toEqual([
      'asks, early',
      'asks, late',
      'review, old',
      'review, new',
    ]);
    expect(waiting[0]?.ask).toEqual({ kind: 'permission', tool: 'Bash' });
    expect(waiting[2]?.ask).toEqual({ kind: 'review' });
  });

  it('lists at most the first few waiting runs but counts them all', () => {
    for (let i = 0; i < MAX_SIDEBAR_WAITING + 3; i += 1)
      store(`asks ${i}`, 'waiting', { updated: i });
    const { waiting, waitingTotal } = summary();
    expect(waiting).toHaveLength(MAX_SIDEBAR_WAITING);
    expect(waitingTotal).toBe(MAX_SIDEBAR_WAITING + 3);
  });

  it('keeps to the project when one is given', () => {
    store('game asks', 'waiting');
    store('book asks', 'waiting', { projectId: BOOK });
    store('book done', 'done', { projectId: BOOK });
    expect(summary(BOOK).counts.waiting).toBe(1);
    expect(summary(BOOK).counts.done).toBe(1);
    expect(summary(BOOK).waiting.map((r) => r.title)).toEqual(['book asks']);
    expect(summary(GAME).counts.done).toBe(0);
    expect(summary().counts.waiting).toBe(2);
  });

  it('agrees with `runState` for every status and review', () => {
    const statuses: AgentRun['status'][] = [
      'queued',
      'running',
      'waiting',
      'done',
      'failed',
      'stopped',
      'interrupted',
      'limited',
      'cloud',
    ];
    const reviews: AgentRun['review'][] = [
      null,
      'pending',
      'accepted',
      'discarded',
    ];
    const expected: Record<RunState, number> = {
      working: 0,
      waiting: 0,
      limit: 0,
      review: 0,
      queued: 0,
      done: 0,
      failed: 0,
    };
    for (const status of statuses)
      for (const review of reviews) {
        store(`${status} ${review}`, status, { review });
        expected[runState({ status, review })] += 1;
      }
    expect(summary().counts).toEqual(expected);
  });

  it('shows an empty project as zeros', () => {
    const empty = summary(BOOK);
    expect(empty.waiting).toEqual([]);
    expect(Object.values(empty.counts).every((count) => count === 0)).toBe(
      true,
    );
  });
});
