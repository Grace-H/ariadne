// @vitest-environment happy-dom
import type { Project } from '@ariadne/contracts';
import { searchSinceTime, suggestSearchTitle } from '@ariadne/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drawSearch, searchKey } from './search-part.ts';
import { createSearchWatch, type SearchPart } from './search-watch.ts';
import { searchOf } from './search-of.ts';

const part: SearchPart = {
  id: 'search',
  type: 'search',
  hidden: false,
  title: 'Pages changed this week',
  kind: 'page',
  words: '',
  since: 'week',
};

const actions = () => ({
  openPage: vi.fn(),
  openTask: vi.fn(),
  seeAll: vi.fn(),
  edit: vi.fn(),
  remove: vi.fn(),
  retry: vi.fn(),
});

const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `page-${i}`,
    title: `Page ${i}`,
  }));

describe('a smart section', () => {
  it('lists at most ten rows with a See all row, and opens a row’s page', () => {
    const act = actions();
    const section = drawSearch(part, { result: { rows: rows(11) } }, act);
    const buttons = [...section.querySelectorAll('.part-rows button')];
    expect(buttons).toHaveLength(11);
    expect(buttons[0]?.textContent).toBe('Page 0');
    (buttons[0] as HTMLButtonElement).click();
    expect(act.openPage).toHaveBeenCalledWith('page-0');
    (buttons[10] as HTMLButtonElement).click();
    expect(act.seeAll).toHaveBeenCalledWith(part);
    expect(buttons[10]?.textContent).toBe('See all');
  });

  it('has no See all row when ten or fewer match, and opens tasks as tasks', () => {
    const act = actions();
    const section = drawSearch(
      { ...part, kind: 'task' },
      { result: { rows: rows(3) } },
      act,
    );
    const buttons = [...section.querySelectorAll('.part-rows button')];
    expect(buttons.map((b) => b.textContent)).toEqual([
      'Page 0',
      'Page 1',
      'Page 2',
    ]);
    (buttons[1] as HTMLButtonElement).click();
    expect(act.openTask).toHaveBeenCalledWith('page-1');
  });

  it('says so while it looks, when nothing matches and when the search failed', () => {
    const act = actions();
    const text = (result: Parameters<typeof drawSearch>[1]['result']) =>
      drawSearch(part, { result }, act).querySelector('.part-rows')
        ?.textContent;
    expect(text(undefined)).toContain('Searching');
    expect(text({ rows: [] })).toContain('No pages match yet.');
    const failed = drawSearch(part, { result: 'failed' }, act);
    expect(failed.textContent).toContain('Couldn’t search just now.');
    failed.querySelector<HTMLButtonElement>('.part-retry')!.click();
    expect(act.retry).toHaveBeenCalled();
  });

  it('draws again only when what it shows changes', () => {
    const same = searchKey(part, { result: { rows: rows(2) } });
    expect(searchKey(part, { result: { rows: rows(2) } })).toBe(same);
    expect(searchKey(part, { result: { rows: rows(3) } })).not.toBe(same);
    expect(
      searchKey({ ...part, title: 'Renamed' }, { result: { rows: rows(2) } }),
    ).not.toBe(same);
  });

  it('names its heading and opens the search from it', () => {
    const act = actions();
    const section = drawSearch(part, { result: { rows: [] } }, act);
    const heading = section.querySelector<HTMLButtonElement>('.section-fold')!;
    expect(heading.textContent).toBe('Pages changed this week');
    heading.click();
    expect(act.seeAll).toHaveBeenCalledWith(part);
    expect(
      section.querySelector('.section-add')?.getAttribute('aria-label'),
    ).toBe('Pages changed this week: edit or remove');
  });
});

describe('what a smart section looks for', () => {
  it('starts this week on Monday, today at midnight and this month on the 1st', () => {
    const wednesday = new Date(2026, 11, 16, 15, 30);
    const at = (since: 'any' | 'today' | 'week' | 'month') =>
      searchSinceTime(since, wednesday);
    expect(at('any')).toBeUndefined();
    expect(new Date(at('today')!)).toEqual(new Date(2026, 11, 16));
    expect(new Date(at('week')!)).toEqual(new Date(2026, 11, 14));
    expect(new Date(at('month')!)).toEqual(new Date(2026, 11, 1));
    // A Sunday belongs to the week that began the Monday before.
    expect(
      new Date(searchSinceTime('week', new Date(2026, 11, 20, 9))!),
    ).toEqual(new Date(2026, 11, 14));
  });

  it('is named after the search when it has no title', () => {
    expect(suggestSearchTitle({ kind: 'page', words: '', since: 'week' })).toBe(
      'Pages changed this week',
    );
    expect(
      suggestSearchTitle({ kind: 'task', words: 'bug', since: 'any' }),
    ).toBe('Tasks about “bug”');
    expect(suggestSearchTitle({ kind: 'page', words: '', since: 'any' })).toBe(
      'Recent pages',
    );
  });

  it('hands the palette the same search for See all', () => {
    const [filters, words] = searchOf(
      { id: 'p1', name: 'Orchid' },
      { ...part, words: 'plan' },
      new Date(2026, 11, 16, 12),
    );
    expect(words).toBe('plan');
    expect(filters).toEqual({
      kind: 'page',
      project: { id: 'p1', name: 'Orchid' },
      after: { day: '2026-12-14', words: 'this week' },
    });
  });
});

describe('a section’s words, read as the search window reads them', () => {
  const orchid = { id: 'p1', name: 'Orchid' };
  const noon = new Date(2026, 11, 16, 12);

  it('reads old plain words as themselves', () => {
    const [filters, words] = searchOf(
      orchid,
      { ...part, since: 'any', words: 'weekly plan' },
      noon,
    );
    expect(words).toBe('weekly plan');
    expect(filters).toEqual({ kind: 'page', project: orchid });
  });

  it('hands the palette phrases, left-out words and the rest as chips', () => {
    const [filters, words] = searchOf(
      orchid,
      {
        ...part,
        since: 'any',
        words: 'plan "lantern festival" -boss in:title task: after:friday',
      },
      noon,
    );
    expect(words).toBe('plan');
    expect(filters).toEqual({
      kind: 'task',
      project: orchid,
      after: { day: '2026-12-11', words: 'friday' },
      phrases: ['lantern festival'],
      excluded: ['boss'],
      titleOnly: true,
    });
  });

  it('asks the host in the same words, a typed day counting beside its time', async () => {
    vi.useFakeTimers();
    const call = vi.fn(() => Promise.resolve([]));
    const watch = createSearchWatch(
      {
        call,
        onHostEvent: vi.fn(),
        onHostState: vi.fn(),
        getHostState: () => new Promise<never>(() => {}),
      } as never,
      vi.fn(),
    );
    watch.watch(orchid as Project, [
      { ...part, since: 'any', words: 'plan "a b" -c in:title' },
      { ...part, id: 'tasks', words: 'task: after:2020-01-01' },
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect(call).toHaveBeenCalledWith(
      'pages.search',
      expect.objectContaining({ query: 'plan "a b" -c in:title' }),
    );
    // The section's own time starts later than the day typed, so it wins.
    expect(call).toHaveBeenCalledWith('tasks.search', {
      query: '',
      projectId: 'p1',
      limit: 11,
      after: searchSinceTime('week', new Date())!,
    });
    vi.useRealTimers();
  });
});

describe('the search watch', () => {
  const project = { id: 'p1', name: 'Orchid' } as Project;
  let heard: ((event: { event: string }) => void)[];
  let call: ReturnType<typeof vi.fn>;
  const make = (changed = vi.fn()) => {
    heard = [];
    call = vi.fn(() => Promise.resolve([]));
    const api = {
      call,
      onHostEvent: (listener: (event: { event: string }) => void) =>
        void heard.push(listener),
      onHostState: vi.fn(),
      getHostState: () => new Promise<never>(() => {}),
    };
    return { watch: createSearchWatch(api as never, changed), changed };
  };
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('asks for the project’s pages since the start of the week, without archived ones', async () => {
    const { watch, changed } = make();
    call.mockResolvedValueOnce([
      { id: 'a', title: 'Kept', snippet: '' },
      { id: 'b', title: 'Archived', snippet: '', archived: true },
    ]);
    watch.watch(project, [part]);
    await vi.advanceTimersByTimeAsync(0);
    expect(call).toHaveBeenCalledWith(
      'pages.search',
      expect.objectContaining({
        projectId: 'p1',
        query: '',
        after: expect.any(String),
      }),
    );
    expect(watch.state(part)).toEqual({ rows: [{ id: 'a', title: 'Kept' }] });
    expect(changed).toHaveBeenCalled();
  });

  it('asks for tasks with tasks.search', async () => {
    const { watch } = make();
    const tasks = { ...part, kind: 'task' as const, since: 'any' as const };
    watch.watch(project, [tasks]);
    await vi.advanceTimersByTimeAsync(0);
    expect(call).toHaveBeenCalledWith('tasks.search', {
      query: '',
      projectId: 'p1',
      limit: 11,
    });
  });

  it('looks again once, soon after pages change in a burst', async () => {
    const { watch } = make();
    watch.watch(project, [part]);
    await vi.advanceTimersByTimeAsync(0);
    call.mockClear();
    for (let i = 0; i < 5; i += 1)
      heard.forEach((l) => l({ event: 'pages.changed' }));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('keeps the rows it has when a later look fails, and says so when it never had any', async () => {
    const { watch } = make();
    call.mockResolvedValueOnce([{ id: 'a', title: 'A', snippet: '' }]);
    watch.watch(project, [part]);
    await vi.advanceTimersByTimeAsync(0);
    call.mockRejectedValueOnce(new Error('offline'));
    watch.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.state(part)).toEqual({ rows: [{ id: 'a', title: 'A' }] });
    const fresh = { ...part, words: 'other' };
    call.mockRejectedValueOnce(new Error('offline'));
    watch.watch(project, [fresh]);
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.state(fresh)).toBe('failed');
  });

  it('forgets answers when the project or its sections change', async () => {
    const { watch } = make();
    watch.watch(project, [part]);
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.state(part)).toBeDefined();
    watch.watch({ ...project, id: 'p2' }, [part]);
    expect(watch.state(part)).toBeUndefined();
    watch.watch(undefined, []);
    call.mockClear();
    heard.forEach((l) => l({ event: 'pages.changed' }));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(call).not.toHaveBeenCalled();
  });
});

describe('Add to sidebar for a search', () => {
  it('is one of the choices and needs its questions asked', async () => {
    const { addChoices } = await import('./part-edit.ts');
    const choice = addChoices([]).find((c) => c.type === 'search');
    expect(choice).toMatchObject({ label: 'Search…', needsTarget: true });
  });
});
