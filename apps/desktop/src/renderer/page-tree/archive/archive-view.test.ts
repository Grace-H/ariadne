// @vitest-environment happy-dom
import type { Page } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shell } from '../../shell.ts';
import { createArchiveView } from './archive-view.ts';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const page = (n: number, archivedAt: string | null): Page => ({
  id: id(n),
  parentId: null,
  title: `Page ${n}`,
  icon: '',
  position: n,
  isTemplate: false,
  isDatabase: false,
  projectId: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  archivedAt,
});

function setup(pages: Page[]) {
  document.body.innerHTML = '<details id="archive"></details>';
  const opened: string[] = [];
  const shell = {
    pages,
    projects: [],
    archivedProjects: [],
    selectedProject: undefined,
    showPages: vi.fn(),
    openPage: (pageId: string) => {
      opened.push(pageId);
      return Promise.resolve();
    },
    run: (work: Promise<unknown>) => void work,
  } as unknown as Shell;
  const restore = vi.fn((pageId: string) => {
    shell.pages = shell.pages.map((p) =>
      p.id === pageId ? { ...p, archivedAt: null } : p,
    );
    view.render();
    return Promise.resolve();
  });
  const view = createArchiveView({
    root: document.querySelector<HTMLDetailsElement>('#archive')!,
    shell,
    restore,
  });
  view.setConnected(true);
  view.render();
  const root = document.querySelector('#archive')!;
  const titles = () =>
    [...root.querySelectorAll('.archive-open')].map((b) => b.textContent);
  return { view, root, restore, opened, titles, shell };
}

beforeEach(() => document.body.replaceChildren());
afterEach(() => vi.restoreAllMocks());

describe('the Archive at the foot of the sidebar', () => {
  it('says it is empty, then counts and lists archived pages, newest first', () => {
    const t = setup([page(1, null)]);
    expect(t.root.querySelector('summary')?.getAttribute('aria-label')).toBe(
      'Archive, empty',
    );
    expect(t.root.textContent).toContain('Nothing is archived.');
    t.shell.pages = [
      page(1, '2026-12-10T10:00:00.000Z'),
      page(2, '2026-12-12T10:00:00.000Z'),
    ];
    t.view.render();
    expect(t.root.querySelector('.trash-count')?.textContent).toBe('2');
    expect(t.root.querySelector('summary')?.getAttribute('aria-label')).toBe(
      'Archive, 2 pages',
    );
    expect(t.titles()).toEqual(['Page 2', 'Page 1']);
  });

  it('opens a page from its title', () => {
    const t = setup([page(1, '2026-12-10T10:00:00.000Z')]);
    t.root.querySelector<HTMLButtonElement>('.archive-open')!.click();
    expect(t.opened).toEqual([id(1)]);
  });

  it('restores a page and moves focus to the row that took its place', async () => {
    const t = setup([
      page(1, '2026-12-10T10:00:00.000Z'),
      page(2, '2026-12-11T10:00:00.000Z'),
      page(3, '2026-12-12T10:00:00.000Z'),
    ]);
    const buttons = () =>
      [...t.root.querySelectorAll<HTMLButtonElement>('li')].map((li) =>
        li.querySelector<HTMLButtonElement>(
          'button[data-focus-key$=":restore"]',
        )!,
      );
    // Newest first: 3, 2, 1. Restore the middle one.
    buttons()[1]!.focus();
    buttons()[1]!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(t.restore).toHaveBeenCalledWith(id(2));
    expect(t.titles()).toEqual(['Page 3', 'Page 1']);
    // Focus lands in the list, on the row that followed it: never on the page.
    expect(document.activeElement).toBe(
      t.root.querySelector(`[data-id="${id(1)}"] button`),
    );
  });

  it('leaves a button alone while nothing it shows has changed', () => {
    const t = setup([page(1, '2026-12-10T10:00:00.000Z')]);
    const before = t.root.querySelector('.trash-item');
    t.view.render();
    expect(t.root.querySelector('.trash-item')).toBe(before);
  });

  it('turns Restore off while the host is away', () => {
    const t = setup([page(1, '2026-12-10T10:00:00.000Z')]);
    t.view.setConnected(false);
    expect(
      t.root.querySelector<HTMLButtonElement>(
        'button[data-focus-key$=":restore"]',
      )?.disabled,
    ).toBe(true);
  });
});
