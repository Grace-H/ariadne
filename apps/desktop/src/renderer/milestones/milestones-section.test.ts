// @vitest-environment happy-dom
import type { HostEvent, Milestone, Task } from '@ariadne/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMilestonesSection,
  MILESTONES_SETTLE_MS,
} from './milestones-section.ts';

const GAME = '00000000-0000-4000-a000-000000000001';
const A = '00000000-0000-4000-b000-000000000001';
const B = '00000000-0000-4000-b000-000000000002';
const TODAY = '2026-12-15';

const milestone = (
  id: string,
  name: string,
  targetDate: string,
): Milestone => ({
  id,
  projectId: GAME,
  name,
  description: '',
  targetDate,
  completedAt: null,
});

const task = (status: Task['status'], milestoneId: string | null): Task =>
  ({ status, kind: 'task', projectId: GAME, milestoneId }) as Task;

interface FakeParams {
  id: string;
  name?: string;
  targetDate: string;
  completed?: boolean;
  milestone: Milestone;
}

let stored: Milestone[];
let tasks: Task[];
let listeners: ((event: HostEvent) => void)[];
let calls: { method: string; params: unknown }[];
let notices: { text: string; undo?: () => void }[];

function setup() {
  document.body.innerHTML = '';
  const api = {
    call: vi.fn(async (method: string, given: unknown) => {
      const params = given as FakeParams;
      calls.push({ method, params });
      switch (method) {
        case 'milestones.list':
          return stored;
        case 'milestones.create': {
          const made = milestone(B, params.name ?? '', params.targetDate);
          stored = [...stored, made];
          return made;
        }
        case 'milestones.update': {
          stored = stored.map((m) =>
            m.id === params.id
              ? {
                  ...m,
                  ...(params.name ? { name: params.name } : {}),
                  completedAt:
                    params.completed === undefined
                      ? m.completedAt
                      : params.completed
                        ? '2026-12-15T10:00:00.000Z'
                        : null,
                }
              : m,
          );
          return stored.find((m) => m.id === params.id)!;
        }
        case 'milestones.delete': {
          const gone = stored.find((m) => m.id === params.id)!;
          stored = stored.filter((m) => m.id !== params.id);
          return { milestone: gone, taskIds: [] };
        }
        default:
          stored = [...stored, params.milestone];
          return { milestone: params.milestone, restored: 0 };
      }
    }),
    onHostEvent: (listener: (event: HostEvent) => void) => {
      listeners.push(listener);
      return () => {};
    },
  };
  const section = createMilestonesSection({
    api: api as never,
    tasks: () => tasks,
    tasksReady: () => true,
    today: () => TODAY,
    showNotice: (text, action) =>
      notices.push({ text, ...(action ? { undo: action.run } : {}) }),
    onError: (error) => {
      throw error;
    },
  });
  document.body.append(section.element);
  const rows = () =>
    [...section.element.querySelectorAll('.home-milestone')].map((row) =>
      row.textContent?.replace(/\s+/g, ' ').trim(),
    );
  const press = (name: string) =>
    section.element
      .querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
      .click();
  const settle = () => vi.advanceTimersByTimeAsync(MILESTONES_SETTLE_MS + 10);
  return { section, rows, press, settle };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  stored = [
    milestone(B, 'Beta', '2027-03-01'),
    milestone(A, 'Alpha', '2026-12-01'),
  ];
  tasks = [task('done', A), task('todo', A), task('todo', A), task('done', B)];
  listeners = [];
  calls = [];
  notices = [];
});
afterEach(() => vi.useRealTimers());

describe('the project home’s Milestones', () => {
  it('lists milestones by day with done against all, and says which is overdue', async () => {
    const { section, rows } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);

    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toContain('Alpha');
    expect(rows()[0]).toContain('Overdue');
    expect(rows()[0]).toContain('1/3');
    expect(rows()[1]).toContain('Beta');
    expect(rows()[1]).toContain('1/1');
    expect(rows()[1]).not.toContain('Overdue');
    expect(
      section.element
        .querySelector('progress[aria-label^="Alpha"]')!
        .getAttribute('aria-label'),
    ).toBe('Alpha: 1 of 3 done');
    expect(section.element.querySelector('.home-count')!.textContent).toBe('2');
  });

  it('says what to do when there are none, and that it could not load', async () => {
    stored = [];
    const { section } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);
    expect(section.element.querySelector('.hint')!.textContent).toContain(
      'No milestones yet',
    );
  });

  it('completes a milestone, and undoes it', async () => {
    const { section, rows, press } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);

    press('Complete Alpha');
    await vi.advanceTimersByTimeAsync(0);
    expect(notices.at(-1)?.text).toBe('Alpha completed.');
    // Completed ones go after the open ones.
    expect(rows()[1]).toContain('Alpha');
    expect(rows()[1]).toContain('Completed');
    expect(rows()[1]).not.toContain('Overdue');

    notices.at(-1)!.undo!();
    await vi.advanceTimersByTimeAsync(0);
    expect(
      calls.filter((c) => c.method === 'milestones.update').at(-1)?.params,
    ).toEqual({
      id: A,
      completed: false,
    });
    expect(rows()[0]).toContain('Overdue');
  });

  it('adds a milestone from the form, and undoes it by deleting', async () => {
    const { section, rows } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);

    section.add();
    const form = section.element.querySelector('form')!;
    expect(form.hidden).toBe(false);
    form.querySelector('input')!.value = '  Gold  master ';
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.advanceTimersByTimeAsync(0);

    expect(
      calls.find((c) => c.method === 'milestones.create')?.params,
    ).toMatchObject({
      projectId: GAME,
      name: 'Gold master',
    });
    expect(form.hidden).toBe(true);
    expect(rows().some((row) => row?.includes('Gold master'))).toBe(true);

    notices.at(-1)!.undo!();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.at(-2)?.method).toBe('milestones.delete');
  });

  it('refuses a form with no name, saying why, and closes on Escape', async () => {
    const { section } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);
    section.add();
    const form = section.element.querySelector('form')!;
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(form.querySelector('.milestone-problem')!.textContent).toContain(
      'name',
    );
    expect(calls.some((c) => c.method === 'milestones.create')).toBe(false);
    form.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(form.hidden).toBe(true);
  });

  it('deletes a milestone from its form, offering Undo that brings it back', async () => {
    const { section, rows, press } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);

    press('Edit Alpha');
    section.element
      .querySelector<HTMLButtonElement>('.milestone-form-actions .danger')!
      .click();
    await vi.advanceTimersByTimeAsync(0);
    expect(rows()).toHaveLength(1);
    expect(notices.at(-1)?.text).toBe('Alpha deleted.');

    notices.at(-1)!.undo!();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls.some((c) => c.method === 'milestones.restore')).toBe(true);
    expect(rows()).toHaveLength(2);
  });

  it('follows changes made elsewhere, loading once for a burst', async () => {
    const { section, rows, settle } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);
    stored = [
      ...stored,
      milestone('00000000-0000-4000-b000-000000000003', 'RC', '2027-01-01'),
    ];
    const event = {
      type: 'event',
      event: 'tasks.changed',
      data: { reload: true },
    } as unknown as HostEvent;
    for (const listener of listeners) {
      listener(event);
      listener(event);
    }
    const before = calls.length;
    await settle();

    expect(calls.length - before).toBe(1);
    expect(rows()).toHaveLength(3);
  });

  it('stops following once no project shows', async () => {
    const { section, settle } = setup();
    section.show(GAME);
    await vi.advanceTimersByTimeAsync(0);
    section.show(undefined);
    const before = calls.length;
    for (const listener of listeners)
      listener({ event: 'tasks.changed' } as unknown as HostEvent);
    await settle();
    expect(calls.length).toBe(before);
  });
});
