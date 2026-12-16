// @vitest-environment happy-dom
import type { HostEvent, Page } from '@ariadne/contracts';
import { describe, expect, it } from 'vitest';
import type { Shell } from '../../shell.ts';
import type { TreeRow } from '../tree.ts';
import { renderTreeRow } from './tree-row.ts';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const page = (n: number, parentId: string | null): Page =>
  ({
    id: id(n),
    title: `Page ${n}`,
    parentId,
    projectId: null,
    icon: '',
    isDatabase: false,
    isTemplate: false,
    createdAt: '2026-12-16T00:00:00.000Z',
  }) as Page;

/** A window whose host has already said an agent works in page 3. */
function shellWorkingIn(...pageIds: string[]): Shell {
  const activity = [
    {
      runId: id(100),
      title: 'Write the rules',
      harness: 'claude',
      projectId: null,
      pageIds,
    },
  ];
  const pages = [page(1, null), page(2, id(1)), page(3, id(2))];
  return {
    api: {
      call: () => Promise.resolve([]),
      onHostEvent: (listener: (event: HostEvent) => void) =>
        listener({
          type: 'event',
          event: 'runs.activity',
          data: { activity },
        } as HostEvent),
      onHostState: () => undefined,
      getHostState: () => new Promise(() => undefined),
    },
    current: undefined,
    dailyNotes: [],
    selectedProject: 'none',
    projects: [],
    pagesById: new Map(pages.map((p) => [p.id, p])),
  } as unknown as Shell;
}

const row = (
  shell: Shell,
  n: number,
  { hasChildren = false, expanded = true } = {},
): HTMLLIElement => {
  const node: TreeRow = {
    page: shell.pagesById.get(id(n))!,
    level: 1,
    position: 1,
    siblings: 1,
    hasChildren,
    expanded,
    rows: 0,
  };
  const none = () => undefined;
  return renderTreeRow(shell, node, undefined, {
    open: none,
    add: none,
    fold: none,
    menu: none,
    drag: none,
    key: none,
    focus: none,
  });
};

describe('a tree row’s amber dot', () => {
  it('shows after the title of a page an agent works in, with the run in its words', () => {
    const shell = shellWorkingIn(id(3));
    const dot = row(shell, 3).querySelector('.working-dot')!;
    expect(dot.previousElementSibling?.classList.contains('label')).toBe(true);
    expect(dot.getAttribute('aria-label')).toBe(
      'Claude Code is working here: Write the rules',
    );
    expect(row(shell, 2).querySelector('.working-dot')).toBeNull();
  });

  it('shows on a folded page for work inside it, but not on an open one', () => {
    const shell = shellWorkingIn(id(3));
    expect(
      row(shell, 1, { hasChildren: true, expanded: false }).querySelector(
        '.working-dot',
      ),
    ).not.toBeNull();
    expect(
      row(shell, 1, { hasChildren: true, expanded: true }).querySelector(
        '.working-dot',
      ),
    ).toBeNull();
  });
});
