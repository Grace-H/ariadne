// @vitest-environment happy-dom
import type { HostEvent, Page, RunActivity } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { showWorking } from './dot.ts';
import { runActivityOf } from './feed.ts';
import { runsFor, syncWorking } from './sync.ts';
import { runsBelowPage, workingWords } from './working.ts';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const run = (
  n: number,
  title: string,
  pageIds: string[] = [],
): RunActivity => ({
  runId: id(n),
  title,
  harness: 'claude',
  projectId: id(900),
  pageIds,
});
const page = (n: number, parentId: string | null): Page =>
  ({ id: id(n), parentId, projectId: id(900), title: `P${n}` }) as Page;

function fakeApi(first: RunActivity[] = []) {
  const events: ((event: HostEvent) => void)[] = [];
  const states: ((state: { status: string }) => void)[] = [];
  let answer: (value: RunActivity[]) => void = () => undefined;
  const api = {
    call: vi.fn(
      () =>
        new Promise<RunActivity[]>((resolve) => {
          answer = resolve;
          if (first.length) resolve(first);
        }),
    ),
    onHostEvent: (listener: (event: HostEvent) => void) => {
      events.push(listener);
    },
    onHostState: (listener: (state: { status: string }) => void) => {
      states.push(listener);
    },
    getHostState: () => Promise.resolve({ status: 'connected' }),
  };
  return {
    api: api as never,
    call: api.call,
    push: (activity: RunActivity[]) =>
      events.forEach((send) =>
        send({ type: 'event', event: 'runs.activity', data: { activity } }),
      ),
    state: (status: string) => states.forEach((send) => send({ status })),
    answer: (list: RunActivity[]) => answer(list),
  };
}

describe('the run activity feed', () => {
  it('loads once connected, takes pushed lists and tells listeners only of changes', async () => {
    const host = fakeApi([run(1, 'Fix saves')]);
    const feed = runActivityOf(host.api);
    expect(runActivityOf(host.api)).toBe(feed);
    const heard = vi.fn();
    feed.onChange(heard);
    await vi.waitFor(() => expect(feed.list()).toHaveLength(1));
    host.push([run(1, 'Fix saves')]);
    expect(heard).toHaveBeenCalledTimes(1);
    host.push([run(1, 'Fix saves'), run(2, 'Write rules')]);
    expect(feed.list()).toHaveLength(2);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('lets a pushed list win over an older answer, and clears when the host goes', async () => {
    const host = fakeApi();
    const feed = runActivityOf(host.api);
    await vi.waitFor(() => expect(host.call).toHaveBeenCalled());
    host.push([]);
    host.answer([run(1, 'Old answer')]);
    await Promise.resolve();
    expect(feed.list()).toEqual([]);
    host.push([run(2, 'Now')]);
    host.state('disconnected');
    expect(feed.list()).toEqual([]);
  });
});

describe('what a dot says', () => {
  it('names one run and its agent, or counts several', () => {
    expect(workingWords([run(1, 'Fix saves')])).toBe(
      'Claude Code is working here: Fix saves',
    );
    expect(workingWords([run(1, '  ')], 'in this project')).toBe(
      'Claude Code is working in this project: Untitled run',
    );
    expect(
      workingWords([run(1, 'A'), run(2, 'B'), run(3, 'C'), run(4, 'D')]),
    ).toBe('4 agents are working here: A, B, C and 1 more');
  });

  it('puts a dot after the marked child, changes its words in place and takes it off', () => {
    const host = document.createElement('div');
    host.innerHTML = '<span data-dot-after>Name</span><button>+</button>';
    showWorking(host, [run(1, 'Fix saves')]);
    const dot = host.querySelector('.working-dot')!;
    expect(dot.previousElementSibling?.textContent).toBe('Name');
    expect(dot.getAttribute('role')).toBe('img');
    expect(dot.getAttribute('aria-label')).toBe(dot.getAttribute('title'));
    showWorking(host, [run(1, 'Fix saves'), run(2, 'Write rules')]);
    expect(host.querySelector('.working-dot')).toBe(dot);
    expect(dot.getAttribute('aria-label')).toContain('2 agents');
    showWorking(host, []);
    expect(host.querySelector('.working-dot')).toBeNull();
  });
});

describe('which rows get a dot', () => {
  const pages = new Map(
    [page(1, null), page(2, id(1)), page(3, id(2)), page(4, null)].map((p) => [
      p.id,
      p,
    ]),
  );
  const activity = [run(1, 'Deep', [id(3)]), run(2, 'Flat', [id(4)])];

  it('marks a page by its own runs, a folded page by the runs inside it too', () => {
    const now = { activity, pagesById: pages };
    expect(runsFor(`page:${id(3)}`, now).map((r) => r.title)).toEqual(['Deep']);
    expect(runsFor(`page:${id(1)}`, now)).toEqual([]);
    expect(runsFor(`branch:${id(1)}`, now).map((r) => r.title)).toEqual([
      'Deep',
    ]);
    expect(runsBelowPage(activity, pages, id(4))).toEqual([]);
  });

  it('marks a project, and its Pages section by pages of that project only', () => {
    const now = { activity, pagesById: pages };
    expect(runsFor(`project:${id(900)}`, now)).toHaveLength(2);
    expect(runsFor(`project:${id(901)}`, now)).toEqual([]);
    expect(runsFor(`pages:${id(900)}`, now)).toHaveLength(2);
    expect(runsFor(`pages:${id(901)}`, now)).toEqual([]);
    expect(runsFor('pages:*', now)).toHaveLength(2);
  });

  it('survives a parent loop in the data', () => {
    const loop = new Map([
      [id(1), page(1, id(2))],
      [id(2), page(2, id(1))],
    ]);
    expect(runsBelowPage([run(1, 'x', [id(1)])], loop, id(9))).toEqual([]);
  });

  it('syncs every marked element of a root in place', () => {
    const root = document.createElement('div');
    root.innerHTML = `<div data-working="page:${id(4)}"></div><div data-working="page:${id(3)}"></div>`;
    syncWorking(root, { activity, pagesById: pages });
    const [flat, deep] = [...root.children];
    expect(flat?.querySelector('.working-dot')?.getAttribute('title')).toBe(
      'Claude Code is working here: Flat',
    );
    expect(deep?.querySelector('.working-dot')).not.toBeNull();
    syncWorking(root, { activity: [], pagesById: pages });
    expect(root.querySelector('.working-dot')).toBeNull();
  });
});
