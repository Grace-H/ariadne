import type { RunEvent } from '@ariadne/contracts';
import { expect, it } from 'vitest';
import { typicalMs } from '../../../../../../test-fixtures/timing.ts';
import { groupLabel, groupTools, type ToolGroup } from './tool-groups.ts';
import { TimelineRows } from './timeline-rows.ts';

const common = {
  runId: '00000000-0000-4000-8000-0000000000a1',
  at: '2026-12-09T10:00:00.000Z',
};
const call = (id: number, name = 'Read'): RunEvent => ({
  ...common,
  id,
  kind: 'tool',
  toolUseId: String(id),
  name,
  input: '{}',
});
const failure = (id: number, callId: number): RunEvent => ({
  ...common,
  id,
  kind: 'toolResult',
  toolUseId: String(callId),
  text: 'no',
  isError: true,
});
const text = (id: number): RunEvent => ({
  ...common,
  id,
  kind: 'text',
  text: 'hi',
});

function groups(events: RunEvent[], open = new Set<string>()) {
  const rows = new TimelineRows();
  rows.append(events);
  return groupTools(rows.rows, open);
}
const labels = (events: RunEvent[]) =>
  groups(events)
    .filter((row): row is ToolGroup => row.kind === 'group')
    .map(groupLabel);

it('names a group by what its calls did', () => {
  expect(labels([call(1), call(2), call(3)])).toEqual(['Read 3 files']);
  expect(labels([call(1, 'Bash'), call(2, 'Shell')])).toEqual([
    'Ran 2 commands',
  ]);
  expect(labels([call(1), call(2, 'Bash')])).toEqual(['2 tool calls']);
  expect(labels([call(1, 'Mystery'), call(2, 'Mystery')])).toEqual([
    '2 tool calls',
  ]);
});

it('leaves a lone call alone, and splits groups at a message or a failed call', () => {
  expect(groups([call(1)]).map((row) => row.kind)).toEqual(['tool']);
  expect(
    groups([call(1), call(2), text(3), call(4), call(5)]).map(
      (row) => row.kind,
    ),
  ).toEqual(['group', 'event', 'group']);
  expect(
    groups([call(1), call(2), call(3), failure(4, 3), call(5), call(6)]).map(
      (row) => row.kind,
    ),
  ).toEqual(['group', 'tool', 'group']);
});

it('lists a group’s calls only while one of them is open', () => {
  const closed = groups([call(1), call(2)]);
  expect(closed.map((row) => row.kind)).toEqual(['group']);
  const open = groups([call(1), call(2)], new Set(['2']));
  expect(open.map((row) => row.kind)).toEqual(['group', 'tool', 'tool']);
});

it('groups a run of 20,000 calls in a few milliseconds, drawn once per new batch', () => {
  const events: RunEvent[] = [];
  for (let id = 1; id <= 20_000; id++)
    events.push(id % 50 === 0 ? text(id) : call(id));
  const rows = new TimelineRows();
  rows.append(events);
  const open = new Set<string>();
  expect(typicalMs(() => groupTools(rows.rows, open))).toBeLessThan(100);
  expect(groupTools(rows.rows, open).length).toBeLessThan(1_000);
});

it('drops a "setting up" row once the row for how it ended follows', () => {
  const setup = (
    id: number,
    state: 'running' | 'done' | 'failed',
  ): RunEvent => ({
    ...common,
    id,
    kind: 'setup',
    command: 'pnpm install',
    state,
    output: '',
  });
  const states = (events: RunEvent[]) =>
    groups(events).map((row) =>
      row.kind === 'event' && row.event.kind === 'setup'
        ? row.event.state
        : row.kind,
    );
  expect(
    states([
      setup(1, 'running'),
      setup(2, 'failed'),
      setup(3, 'running'),
      setup(4, 'done'),
    ]),
  ).toEqual(['failed', 'done']);
  expect(states([setup(1, 'running')])).toEqual(['running']);
});
