// @vitest-environment happy-dom
import { fakeClones } from './repository-clone/fake-clones.ts';
import { fakeRepositoryStates } from './repository-state/fake-states.ts';
import type { AgentRun, Page, Project, Task } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  createOverview,
  type OverviewOptions,
} from './project-progress/overview.ts';
import { fakeMemory } from './project-memory/fake-memory.ts';
import {
  fakeShared,
  fakeSharedList,
} from './project-shared-files/fake-shared.ts';
import { fakeInstructions } from './project-instructions/fake-instructions.ts';
import {
  createProjectHome,
  HOME_RUNS,
  openTasksOf,
  type ProjectHomeImprove,
  type ProjectHomeOptions,
  type ProjectHomeRuns,
} from './project-home.ts';

const P1 = '00000000-0000-4000-a000-000000000001';
const P2 = '00000000-0000-4000-a000-000000000002';
const NOW = '2026-12-09T00:00:00.000Z';

const project = (
  id: string,
  name: string,
  folders: string[] = [],
): Project => ({
  id,
  name,
  icon: '',
  color: null,
  pinned: false,
  position: 0,
  folders: folders.map((path) => ({ path, missing: path.includes('gone') })),
  ai: null,
  identityId: null,
  cloudRuns: false,
  codexCloudRuns: false,
  archivedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
});

let n = 100;
const uuid = () =>
  `00000000-0000-4000-a000-${String((n += 1)).padStart(12, '0')}`;

const page = (
  title: string,
  projectId: string | null,
  parentId: string | null = null,
  position = 0,
): Page => ({
  id: uuid(),
  parentId,
  title,
  position,
  isTemplate: false,
  isDatabase: false,
  archivedAt: null,
  icon: '',
  projectId,
  createdAt: NOW,
  updatedAt: NOW,
});

const task = (
  title: string,
  projectId: string | null,
  status: Task['status'],
  position = 0,
): Task => ({
  id: uuid(),
  key: `T-${n}`,
  title,
  status,
  position,
  priority: 'none',
  dueDate: null,
  labels: [],
  kind: 'task',
  parentId: null,
  doneAt: status === 'done' ? NOW : null,
  projectId,
  sprintId: null,
  milestoneId: null,
  fieldValues: {},
  blockedBy: [],
  repeat: null,
  remindAt: null,
  fromRun: null,
  today: null,
  createdAt: NOW,
  updatedAt: NOW,
});

function setup(runs?: ProjectHomeRuns, improve?: ProjectHomeImprove) {
  document.body.innerHTML = '<section id="project-home" hidden></section>';
  const root = document.querySelector<HTMLElement>('#project-home')!;
  const top = page('Design', P1, null, 0);
  const state = {
    project: project(P1, 'Game', ['/work/game', '/mnt/gone']) as
      Project | undefined,
    pages: [
      page('Story', P1, null, 1),
      top,
      page('Levels', P1, top.id),
      page('Other', P2),
      page('Loose', null),
    ],
    tasks: [
      task('Write intro', P1, 'todo', 0),
      task('Shipped', P1, 'done'),
      task('Build level', P1, 'doing'),
      task('Elsewhere', P2, 'todo'),
    ],
    tasksReady: true,
  };
  const openPage = vi.fn();
  const openTask = vi.fn();
  const openFolder = vi.fn<(path: string) => Promise<void>>(
    async () => undefined,
  );
  const files = {
    call: vi.fn(filesAnswer),
    openFolder,
    openProjectFile: vi.fn(async () => undefined),
  } as unknown as ProjectHomeOptions['files'];
  const editProjects = vi.fn();
  const linkFolders = vi.fn();
  const errors: unknown[] = [];
  const home = createProjectHome({
    root,
    project: () => state.project,
    pages: () => state.pages,
    tasks: () => state.tasks,
    tasksReady: () => state.tasksReady,
    openPage,
    openTask,
    files,
    editProjects,
    linkFolders,
    restoreProject: vi.fn(),
    instructions: fakeInstructions(),
    memory: fakeMemory(),
    shared: fakeShared(),
    sharedList: fakeSharedList(),
    clones: fakeClones(),
    openSettings: vi.fn(),
    repositoryStates: fakeRepositoryStates(),
    ...(runs ? { runs } : {}),
    ...(improve ? { improve } : {}),
    onError: (error) => errors.push(error),
  });
  const texts = (selector: string) =>
    [...root.querySelectorAll(selector)].map((e) => e.textContent);
  return {
    root,
    state,
    home,
    openPage,
    openTask,
    openFolder,
    editProjects,
    linkFolders,
    errors,
    texts,
  };
}

describe('openTasksOf', () => {
  it('lists open tasks of one project, in progress first', () => {
    const { state } = setup();
    expect(openTasksOf(state.tasks, P1).map((t) => t.title)).toEqual([
      'Build level',
      'Write intro',
    ]);
  });
});

/** The host's answer to the file lists, and to the checks Ready to work asks for. */
async function filesAnswer(method?: string) {
  if (method === 'connections.status') return [];
  if (method === 'repositories.brings')
    return { projectId: '', repositories: [] };
  return { entries: [], truncated: false };
}

describe('project home', () => {
  it('shows the project’s pages as a tree, its open tasks and folders', () => {
    const { home, root, texts } = setup();
    home.show();
    expect(root.querySelector('h1')?.textContent).toBe('Game');
    expect(document.activeElement).toBe(root.querySelector('h1'));
    expect(texts('.home-section > .home-pages > li > button')).toEqual([
      'Design',
      'Story',
    ]);
    expect(texts('.home-pages .home-pages button')).toEqual(['Levels']);
    expect(texts('.home-task-title')).toEqual(['Build level', 'Write intro']);
    expect(texts('.file-roots > li .file-folder')).toEqual([
      '/work/game',
      '/mnt/gone',
    ]);
    expect(texts('.file-roots .badge')).toEqual(['Not found']);
    expect(texts('h2')).toEqual([
      'Workspace',
      'Progress',
      'Pages 3',
      'Open tasks 2',
      'Files',
    ]);
    expect(texts('.home-progress-summary')).toEqual([
      '1 of 3 tasks done · 2 open',
    ]);
  });

  it('opens each item on click', async () => {
    const { home, root, state, openPage, openTask, openFolder, linkFolders } =
      setup();
    home.show();
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button')];
    buttons.find((b) => b.textContent === 'Levels')!.click();
    expect(openPage).toHaveBeenCalledWith(state.pages[2]!.id);
    root.querySelector<HTMLButtonElement>('.home-tasks button')!.click();
    expect(openTask).toHaveBeenCalledWith(state.tasks[2]!.id);
    root
      .querySelector<HTMLButtonElement>('[aria-label^="Show /work/game"]')!
      .click();
    expect(openFolder).toHaveBeenCalledWith('/work/game');
    root.querySelector<HTMLButtonElement>('.link-folder')!.click();
    // The folder picker, not Settings › Projects.
    expect(linkFolders).toHaveBeenCalledWith(state.project);
  });

  it('reports a folder that cannot be opened', async () => {
    const { home, root, openFolder, errors } = setup();
    openFolder.mockRejectedValueOnce(new Error('gone'));
    home.show();
    root
      .querySelector<HTMLButtonElement>('[aria-label^="Show /work/game"]')!
      .click();
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toHaveLength(1);
  });

  it('says when tasks have not loaded yet, and when there is nothing', () => {
    const { home, state, texts } = setup();
    state.tasksReady = false;
    state.pages = [];
    state.project = project(P1, 'Game');
    home.show();
    expect(texts('.hint')).toEqual([
      'Loading…',
      'No pages yet. Choose “New page” to start one here.',
      'Loading…',
      'No folders linked yet.',
    ]);
    state.tasksReady = true;
    state.tasks = [];
    home.render();
    expect(texts('.hint').slice(0, 3)).toEqual([
      'No tasks yet. Tasks you add to this project show here.',
      'No pages yet. Choose “New page” to start one here.',
      'No open tasks.',
    ]);
  });

  it('keeps focus on the same item across a redraw', () => {
    const { home, root, state } = setup();
    home.show();
    root
      .querySelector<HTMLButtonElement>('.home-tasks li:nth-child(2) button')!
      .focus();
    state.tasks = [...state.tasks, task('New one', P1, 'doing', 1)];
    home.render();
    expect(document.activeElement?.textContent).toContain('Write intro');
    // An item that went away leaves focus on the heading, not the body.
    state.tasks = state.tasks.filter((t) => t.title !== 'Write intro');
    home.render();
    expect(document.activeElement).toBe(root.querySelector('h1'));
  });

  it('holds a redraw while a button is pressed', async () => {
    const { home, root, state, texts } = setup();
    home.show();
    root
      .querySelector('.home-tasks button')!
      .dispatchEvent(new Event('pointerdown', { bubbles: true }));
    state.tasks = [];
    home.render();
    expect(texts('.home-task-title')).toHaveLength(2);
    document.dispatchEvent(new Event('pointerup'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(texts('.home-task-title')).toHaveLength(0);
  });

  it('draws nothing while hidden', () => {
    const { home, root } = setup();
    home.render();
    expect(root.querySelector('.home-body .home-section')).toBeNull();
    expect(root.querySelector('.file-roots li')).toBeNull();
    home.show();
    home.hide();
    expect(home.visible).toBe(false);
  });
});

describe('Claude Code runs on the project home', () => {
  const run = (i: number): AgentRun => ({
    id: `00000000-0000-4000-a000-${String(900 + i).padStart(12, '0')}`,
    projectId: P1,
    taskId: null,
    folder: '/work/game',
    title: `Run ${i}`,
    model: null,
    harness: 'claude',
    connection: 'claude',
    identity: null,
    git: null,
    permissionMode: 'acceptEdits',
    where: 'computer',
    cloudUrl: null,
    status: 'done',
    sessionId: null,
    error: null,
    costUsd: null,
    pending: [],
    branch: null,
    review: null,
    pullRequestUrl: null,
    pairedWith: null,
    told: null,
    toldDismissed: null,
    setup: null,
    limitResumesAt: null,
    limitWait: null,
    createdAt: new Date(Date.UTC(2026, 11, 9, 10, i)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 11, 9, 10, i)).toISOString(),
    endedAt: null,
  });

  function withRuns(list: AgentRun[], improve?: ProjectHomeImprove) {
    const calls: unknown[] = [];
    const runs = {
      api: {
        call: vi.fn(async (_method: string, params: unknown) => {
          calls.push(params);
          return list;
        }),
        onHostEvent: () => () => {},
      } as never,
      start: vi.fn(),
      open: vi.fn(),
      showAll: vi.fn(),
    };
    return { runs, calls, ...setup(runs, improve) };
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('lists the latest runs and starts, opens and shows all', async () => {
    const list = Array.from({ length: HOME_RUNS + 2 }, (_, i) => run(i));
    const t = withRuns(list);
    t.home.show();
    await settle();
    expect(t.calls).toEqual([{ projectId: P1 }]);
    const titles = t.texts('.run-link-title');
    expect(titles).toHaveLength(HOME_RUNS);
    expect(titles[0]).toBe(`Run ${HOME_RUNS + 1}`);
    t.root.querySelector<HTMLElement>('.run-link')!.click();
    expect(t.runs.open).toHaveBeenCalledWith(list.at(-1)!.id);
    t.root.querySelector<HTMLButtonElement>('.home-run-start')!.click();
    expect(t.runs.start).toHaveBeenCalledWith(P1);
    t.root.querySelector<HTMLButtonElement>('.home-runs-all')!.click();
    expect(t.runs.showAll).toHaveBeenCalled();
    // A redraw keeps the list without asking the host again.
    t.home.render();
    expect(t.texts('.run-link-title')).toHaveLength(HOME_RUNS);
    expect(t.calls).toHaveLength(1);
  });

  it('offers Improve Ariadne on the Ariadne project only', () => {
    const open = vi.fn();
    let ariadne = P2;
    const t = withRuns([], { isAriadne: (id) => id === ariadne, open });
    t.home.show();
    expect(t.root.querySelector('.home-improve')).toBeNull();
    ariadne = P1;
    t.home.render();
    t.root.querySelector<HTMLButtonElement>('.home-improve')!.click();
    expect(open).toHaveBeenCalled();
  });

  it('cannot start a run without a linked folder', () => {
    const t = withRuns([]);
    t.state.project = project(P1, 'Game');
    t.home.show();
    expect(
      t.root.querySelector<HTMLButtonElement>('.home-run-start')!.disabled,
    ).toBe(true);
  });
});

describe('project home shared files', () => {
  it('binds the shared files list to the project shown after a switch', () => {
    document.body.innerHTML = '<section id="project-home" hidden></section>';
    const root = document.querySelector<HTMLElement>('#project-home')!;
    let shown: Project | undefined = project(P1, 'Game');
    const sharedList = fakeSharedList();
    const api = {
      call: vi.fn(filesAnswer),
      onHostEvent: () => () => {},
    };
    const home = createProjectHome({
      root,
      project: () => shown,
      pages: () => [],
      tasks: () => [],
      tasksReady: () => true,
      openPage: vi.fn(),
      openTask: vi.fn(),
      files: api as unknown as ProjectHomeOptions['files'],
      editProjects: vi.fn(),
      linkFolders: vi.fn(),
      restoreProject: vi.fn(),
      instructions: fakeInstructions(),
      memory: fakeMemory(),
      shared: fakeShared(),
      sharedList,
      clones: fakeClones(),
      openSettings: vi.fn(),
      repositoryStates: fakeRepositoryStates(),
      onError: vi.fn(),
    });
    home.show();
    home.render();
    expect(sharedList.calls).toEqual([`show:${P1}`]);
    shown = project(P2, 'Other');
    home.render();
    home.render();
    expect(sharedList.calls).toEqual([`show:${P1}`, `show:${P2}`]);
  });
});

describe('project home activity', () => {
  it('shows the project’s activity, stops when hidden, and takes the keyboard to it', async () => {
    document.body.innerHTML = '<section id="project-home" hidden></section>';
    const root = document.querySelector<HTMLElement>('#project-home')!;
    const call = vi.fn(async (method: string) =>
      method === 'projects.activity'
        ? { entries: [], more: false }
        : filesAnswer(method),
    );
    const api = { call, onHostEvent: () => () => {} };
    const home = createProjectHome({
      root,
      project: () => project(P1, 'Game'),
      pages: () => [],
      tasks: () => [],
      tasksReady: () => true,
      openPage: vi.fn(),
      openTask: vi.fn(),
      files: api as unknown as ProjectHomeOptions['files'],
      editProjects: vi.fn(),
      linkFolders: vi.fn(),
      restoreProject: vi.fn(),
      instructions: fakeInstructions(),
      memory: fakeMemory(),
      shared: fakeShared(),
      sharedList: fakeSharedList(),
      clones: fakeClones(),
      openSettings: vi.fn(),
      repositoryStates: fakeRepositoryStates(),
      activity: api as unknown as NonNullable<ProjectHomeOptions['activity']>,
      onError: vi.fn(),
    });
    home.show();
    await vi.waitFor(() =>
      expect(root.querySelector('.home-activity .hint')?.textContent).toBe(
        'Nothing happened in the last 7 days.',
      ),
    );
    expect(call).toHaveBeenCalledWith(
      'projects.activity',
      expect.objectContaining({ projectId: P1 }),
    );
    home.focusActivity();
    expect(document.activeElement?.textContent).toBe('Activity');
    home.hide();
    home.show();
    const asked = call.mock.calls.filter(([m]) => m === 'projects.activity');
    expect(asked).toHaveLength(2);
  });
});

it('keeps a goal draft and ignores late history after a project switch', async () => {
  const pending = Promise.withResolvers<{
    entries: unknown[];
    more: boolean;
  }>();
  const api = {
    call: vi.fn(() => pending.promise),
  } as unknown as OverviewOptions['api'];
  const changed = vi.fn();
  const overview = createOverview(
    {
      api,
      takeProject: vi.fn(),
      showNotice: vi.fn(),
      onError: vi.fn(),
      openPage: vi.fn(),
      openTask: vi.fn(),
    },
    changed,
  );
  const first = { ...project(P1, 'Game'), description: '**Play** together' };
  overview.show(first);
  const root = overview.element;
  expect(root.querySelector('strong')?.textContent).toBe('Play');
  root.querySelector<HTMLButtonElement>('[aria-label="Edit goal"]')!.click();
  const goal = root.querySelector<HTMLTextAreaElement>('[aria-label="Goal"]')!;
  goal.value = 'Draft';
  overview.show({ ...first, goal: 'Elsewhere', status: 'Done', statusId: 1 });
  expect(changed).toHaveBeenCalledOnce();
  expect(goal.value).toBe('Draft');
  overview.show(project(P2, 'Other'));
  pending.resolve({
    entries: [
      {
        item: { kind: 'status', status: 'Done', note: 'Old project' },
        actor: { kind: 'user' },
        at: NOW,
      },
    ],
    more: false,
  });
  await pending.promise;
  expect(root.textContent).not.toContain('Old project');
  expect(goal.value).toBe('');
});

function overviewWith(call: (name: string, params: unknown) => unknown) {
  const showNotice = vi.fn();
  const onError = vi.fn();
  const openWebLink = vi.fn<(url: string) => Promise<void>>(() =>
    Promise.resolve(),
  );
  const overview = createOverview(
    {
      api: {
        call: vi.fn(call),
        openWebLink,
      } as unknown as OverviewOptions['api'],
      takeProject: vi.fn(),
      showNotice,
      onError,
      openPage: vi.fn(),
      openTask: vi.fn(),
    },
    vi.fn(),
  );
  return { overview, showNotice, onError, openWebLink };
}

it('shows only web links in a goal as links and never opens other schemes', () => {
  const { overview, openWebLink } = overviewWith(() =>
    Promise.resolve({ entries: [], more: false }),
  );
  overview.show({
    ...project(P1, 'Game'),
    goal: '[x](javascript:alert(1)) [y](file:///etc/passwd) [ok](https://example.com)',
  });
  const links = [...overview.element.querySelectorAll('a')];
  for (const link of links) link.click();
  expect(
    links.every(
      (link) => !/^(javascript|file):/.test(link.getAttribute('href') ?? ''),
    ),
  ).toBe(true);
  expect(
    openWebLink.mock.calls.every(([url]) => String(url).startsWith('https:')),
  ).toBe(true);
});

it('explains an undo that no longer applies, and keeps focus on Post update', async () => {
  const stale = new Error(
    'The project status has changed since. Check the latest update.',
  );
  let posted = false;
  const { overview, showNotice, onError } = overviewWith((name, params) => {
    if (name === 'projects.activity')
      return Promise.resolve({ entries: [], more: false });
    if ((params as { undoStatus?: number }).undoStatus)
      return Promise.reject(stale);
    posted = true;
    return Promise.resolve({
      ...project(P1, 'Game'),
      status: 'On track',
      statusId: 7,
    });
  });
  document.body.append(overview.element);
  overview.show({ ...project(P1, 'Game'), status: 'On track', statusId: 6 });
  const note = overview.element.querySelector<HTMLTextAreaElement>(
    '[aria-label="Status update"]',
  )!;
  const post = [...overview.element.querySelectorAll('button')].find(
    (b) => b.textContent === 'Post update',
  )!;
  note.value = 'Shipped';
  post.focus();
  post.click();
  expect(post.disabled).toBe(true);
  await vi.waitFor(() => expect(showNotice).toHaveBeenCalled());
  expect(posted).toBe(true);
  expect(post.disabled).toBe(false);
  expect(document.activeElement).toBe(post);
  const undo = showNotice.mock.calls[0]![1] as { run: () => void };
  undo.run();
  await vi.waitFor(() => expect(onError).toHaveBeenCalled());
  expect(String((onError.mock.calls[0]![0] as Error).message)).toContain(
    'can’t be undone',
  );
  overview.element.remove();
});
