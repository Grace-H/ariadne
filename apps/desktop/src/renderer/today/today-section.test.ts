// @vitest-environment happy-dom
import type { Task } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { typicalMs } from '../../../../../test-fixtures/timing.ts';
import { createTodaySection } from './today-section.ts';

const TODAY = '2026-12-11';
let n = 0;
function task(title: string, fields: Partial<Task> = {}): Task {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    key: `T-${n}`,
    title,
    status: 'todo',
    position: n,
    priority: 'none',
    dueDate: null,
    labels: [],
    kind: 'task',
    parentId: null,
    doneAt: null,
    projectId: null,
    sprintId: null,
    milestoneId: null,
    fieldValues: {},
    blockedBy: [],
    repeat: null,
    remindAt: null,
    fromRun: null,
    today: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...fields,
  };
}
const on = (day: string, position: number) => ({ today: { day, position } });

/** A promise the test settles by hand, as a slow host would. */
function later<T>() {
  let settle!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  return { promise, settle, fail };
}

function setup(tasks: Task[], ready = true) {
  document.body.innerHTML = '';
  const state = { tasks, ready };
  const answers: ReturnType<typeof later<unknown>>[] = [];
  const call = vi.fn<(method: string, params?: unknown) => Promise<unknown>>(
    () => {
      const answer = later<unknown>();
      answers.push(answer);
      return answer.promise;
    },
  );
  const options = {
    api: { call } as never,
    tasks: () => state.tasks,
    ready: () => state.ready,
    today: () => TODAY,
    take: vi.fn((changed: readonly Task[]) => {
      const byId = new Map(changed.map((t) => [t.id, t]));
      state.tasks = state.tasks.map((t) => byId.get(t.id) ?? t);
    }),
    reload: vi.fn(() => Promise.resolve()),
    openTask: vi.fn(),
    openTasks: vi.fn(),
    onError: vi.fn(),
    className: 'home-section',
  };
  const section = createTodaySection(options);
  document.body.append(section.element);
  section.render();
  const titles = (selector = '.today-list[aria-label="Today"]') =>
    [...section.element.querySelectorAll(`${selector} .today-title`)].map(
      (e) => e.textContent,
    );
  const answer = async (value: unknown) => {
    answers.shift()?.settle(value);
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { section, state, call, options, titles, answer, answers };
}

const press = (target: Element, key: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, ...init }),
  );

describe('Today section', () => {
  it('says it is loading until the tasks arrive, then what goes here', () => {
    const t = setup([], false);
    expect(t.section.element.textContent).toContain('Loading…');
    t.state.ready = true;
    t.section.render();
    expect(t.section.element.textContent).toContain(
      'Nothing planned for today',
    );
    t.section.element
      .querySelector<HTMLButtonElement>('.empty-state button')!
      .click();
    expect(t.options.openTasks).toHaveBeenCalled();
  });

  it('lists the chosen tasks in order, done ones ticked, then From yesterday', () => {
    const t = setup([
      task('Not chosen'),
      task('Second', on(TODAY, 1)),
      task('First', { ...on(TODAY, 0), dueDate: '2026-12-12' }),
      task('Finished', { ...on(TODAY, 2), status: 'done' }),
      task('Left over', on('2026-12-10', 0)),
    ]);
    expect(t.titles()).toEqual(['First', 'Second', 'Finished']);
    expect(t.titles('.today-yesterday')).toEqual(['Left over']);
    const rows = t.section.element.querySelectorAll<HTMLElement>('.today-item');
    expect(rows[0]!.querySelector('.today-due')!.textContent).toMatch(
      /^Due \S/,
    );
    expect(rows[0]!.textContent).not.toContain('2026-12-12');
    expect(rows[2]!.dataset.done).toBe('true');
    expect(
      rows[2]!.querySelector('.task-status-toggle')!.getAttribute('aria-label'),
    ).toBe('Reopen T-4');
    rows[0]!.querySelector<HTMLButtonElement>('.today-open')!.click();
    expect(t.options.openTask).toHaveBeenCalledWith(t.state.tasks[2]!.id);
  });

  it('moves a task with Alt+arrows at once, and keeps it there when the host agrees', async () => {
    const [a, b] = [task('A', on(TODAY, 0)), task('B', on(TODAY, 1))];
    const t = setup([a, b]);
    const open = t.section.element.querySelector<HTMLElement>(
      `[data-focus-key="today:${a.id}"]`,
    )!;
    open.focus();
    press(open, 'ArrowDown', { altKey: true });
    expect(t.titles()).toEqual(['B', 'A']);
    expect(document.activeElement?.textContent).toContain('A');
    expect(t.call).toHaveBeenCalledWith('tasks.planToday', {
      ids: [a.id],
      day: TODAY,
      index: 1,
    });
    // A list loaded meanwhile still has the old order.
    t.section.render();
    expect(t.titles()).toEqual(['B', 'A']);
    await t.answer({
      changed: [
        { ...a, today: { day: TODAY, position: 1 } },
        { ...b, today: { day: TODAY, position: 0 } },
      ],
    });
    expect(t.options.take).toHaveBeenCalled();
    expect(t.titles()).toEqual(['B', 'A']);
  });

  it('puts the order back and says so when a move fails', async () => {
    const t = setup([task('A', on(TODAY, 0)), task('B', on(TODAY, 1))]);
    const open = t.section.element.querySelector<HTMLElement>('.today-open')!;
    press(open, 'ArrowDown', { altKey: true });
    expect(t.titles()).toEqual(['B', 'A']);
    t.answers.shift()?.fail(new Error('Host gone'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(t.titles()).toEqual(['A', 'B']);
    expect(t.options.onError).toHaveBeenCalled();
  });

  it('takes a task out at once, moves focus to the next row, and offers Undo', async () => {
    const [a, b] = [task('A', on(TODAY, 0)), task('B', on(TODAY, 1))];
    const t = setup([a, b]);
    const open = t.section.element.querySelector<HTMLElement>('.today-open')!;
    open.focus();
    press(open, 'Delete');
    expect(t.titles()).toEqual(['B']);
    expect(document.activeElement?.textContent).toContain('B');
    expect(t.call).toHaveBeenCalledWith('tasks.changeMany', {
      ids: [a.id],
      change: { field: 'today', on: false, day: TODAY },
    });
    await t.answer({ changed: [{ ...a, today: null }], undo: 'u-1' });
    const undo = t.section.element.querySelector('.today-undo')!;
    expect(undo.textContent).toContain('Removed the task from Today.');
    press(document.activeElement!, 'z', { ctrlKey: true });
    expect(t.call).toHaveBeenLastCalledWith('tasks.undoMany', { undo: 'u-1' });
    await t.answer({});
    expect(t.options.reload).toHaveBeenCalled();
    expect((undo as HTMLElement).hidden).toBe(true);
  });

  it('keeps or clears everything from yesterday in one click, then focuses Undo', async () => {
    const left = [
      task('Monday', on('2026-12-07', 0)),
      task('Yesterday', on('2026-12-10', 0)),
    ];
    const t = setup(left);
    const clear = [
      ...t.section.element.querySelectorAll<HTMLButtonElement>(
        '.today-yesterday-head button',
      ),
    ].find((b) => b.textContent === 'Clear')!;
    clear.focus();
    clear.click();
    expect(t.section.element.querySelector('.today-yesterday')).toBeNull();
    expect(t.call).toHaveBeenCalledWith('tasks.changeMany', {
      ids: left.map((x) => x.id),
      change: { field: 'today', on: false, day: TODAY },
    });
    await t.answer({
      changed: left.map((x) => ({ ...x, today: null })),
      undo: 'u-2',
    });
    expect(document.activeElement?.textContent).toBe('Undo');
    expect(
      t.section.element.querySelector('.today-undo')!.textContent,
    ).toContain('Removed 2 tasks from Today.');
  });

  it('keeps one task from yesterday for today', async () => {
    const left = task('Left over', on('2026-12-10', 3));
    const t = setup([left]);
    t.section.element
      .querySelector<HTMLButtonElement>(
        `[aria-label="Keep ${left.key} for today"]`,
      )!
      .click();
    expect(t.titles()).toEqual(['Left over']);
    expect(t.call).toHaveBeenCalledWith('tasks.changeMany', {
      ids: [left.id],
      change: { field: 'today', on: true, day: TODAY },
    });
  });

  it('finishes a task from its status circle, at the end of Done', () => {
    const done = task('Done before', { status: 'done' });
    const a = task('A', on(TODAY, 0));
    const t = setup([done, a]);
    t.section.element
      .querySelector<HTMLButtonElement>('.today-item .task-status-toggle')!
      .click();
    expect(t.call).toHaveBeenCalledWith('tasks.move', {
      id: a.id,
      status: 'done',
      index: 1,
      subtasks: 'open',
    });
    expect(
      t.section.element.querySelector<HTMLElement>('.today-item')!.dataset.done,
    ).toBe('true');
  });

  it('moves focus on when a task from yesterday is finished and leaves', () => {
    const a = task('Old A', on('2026-12-10', 0));
    const b = task('Old B', on('2026-12-10', 1));
    const t = setup([a, b]);
    const box = t.section.element.querySelector<HTMLButtonElement>(
      '.today-yesterday .task-status-toggle',
    )!;
    box.focus();
    box.click();
    expect(t.titles('.today-yesterday')).toEqual(['Old B']);
    expect(document.activeElement?.textContent).toContain('Old B');
  });
});

function thousand(day = TODAY) {
  return Array.from({ length: 1000 }, (_, i) =>
    task(`Row ${i + 1}`, on(day, i)),
  );
}

/** happy-dom has no layout. Move the list's box as its parent scrolls. */
function scrolling(section: HTMLElement) {
  const list = section.querySelector<HTMLElement>('.today-list')!;
  let top = 0;
  list.getBoundingClientRect = () => new DOMRect(0, -top, 760, 32000);
  list.getClientRects = () =>
    [list.getBoundingClientRect()] as unknown as DOMRectList;
  return (pixels: number) => {
    top = pixels;
    section.dispatchEvent(new Event('scroll'));
  };
}

describe('Long Today lists', () => {
  it('opens 1,000 tasks and scrolls a 200 px step within the view and frame budgets', () => {
    const tasks = thousand();
    expect(typicalMs(() => setup(tasks))).toBeLessThan(300);
    const { section, titles } = setup(tasks);
    const scroll = scrolling(section.element);
    expect(titles()[0]).toBe('Row 1');
    expect(titles().length).toBeLessThan(100);
    let offset = 0;
    expect(
      typicalMs(() => {
        offset += 200;
        scroll(offset);
      }),
    ).toBeLessThan(34);
    expect(titles()).not.toContain('Row 1');
    scroll(32000 - window.innerHeight);
    expect(titles().at(-1)).toBe('Row 1000');
    expect(titles().length).toBeLessThan(100);
  });

  it('keeps focus through scrolling and a keyboard move, then deletes to the real neighbour', () => {
    const { section, call, state } = setup(thousand());
    const open = section.element.querySelector<HTMLElement>('.today-open')!;
    open.focus();
    scrolling(section.element)(16000);
    expect(document.activeElement).toBe(open);
    press(open, 'ArrowDown', { altKey: true });
    expect(call).toHaveBeenCalledWith('tasks.planToday', {
      ids: [state.tasks[0]!.id],
      day: TODAY,
      index: 1,
    });
    expect(
      document.activeElement?.closest('li')?.getAttribute('aria-posinset'),
    ).toBe('2');
    press(document.activeElement!, 'Delete');
    expect(
      document.activeElement?.querySelector('.today-title')?.textContent,
    ).toBe('Row 3');
  });

  it('keeps focus on a real neighbour when the list shrinks around a far row', () => {
    const { section, state, titles } = setup(thousand());
    const scroll = scrolling(section.element);
    scroll(600 * 32);
    const open = section.element.querySelector<HTMLElement>(
      '[aria-posinset="601"] .today-open',
    )!;
    open.focus();
    // Its neighbours above and below go at once.
    state.tasks = state.tasks.filter((t, i) => i < 590 || i === 600 || i > 700);
    section.render();
    expect(titles()).toContain('Row 601');
    expect(document.activeElement?.closest('.today-item')).not.toBeNull();
    expect(
      document.activeElement?.closest('.today-item')?.getAttribute('data-id'),
    ).toBe(state.tasks[590]!.id);
    // Planned running out: the empty state takes over, focus does not vanish.
    state.tasks = [];
    section.render();
    expect(section.element.textContent).toContain('Nothing planned');
  });

  it('keeps a drag source and drops before a distant task in the full order (index 499 for the 501st row: the source leaves first)', () => {
    const { section, call, state } = setup(thousand());
    const source = section.element.querySelector('.today-item')!;
    source.dispatchEvent(new DragEvent('dragstart'));
    scrolling(section.element)(16000);
    expect(source.isConnected).toBe(true);
    const target = section.element.querySelector('[aria-posinset="501"]')!;
    target.dispatchEvent(new DragEvent('drop'));
    expect(call).toHaveBeenCalledWith('tasks.planToday', {
      ids: [state.tasks[0]!.id],
      day: TODAY,
      index: 499,
    });
  });

  it('windows From yesterday too and keeps the whole group available to Clear', () => {
    const { section, call, titles, state } = setup(thousand('2026-12-10'));
    expect(titles('.today-yesterday').length).toBeLessThan(100);
    scrolling(section.element)(32000 - window.innerHeight);
    expect(titles('.today-yesterday').at(-1)).toBe('Row 1000');
    section.element
      .querySelector<HTMLButtonElement>(
        '[aria-label="Remove all of them from Today"]',
      )!
      .click();
    expect(call).toHaveBeenCalledWith(
      'tasks.changeMany',
      expect.objectContaining({ ids: state.tasks.map((t) => t.id) }),
    );
  });
});
