import type { Project, ProjectWorkspace } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { el, keepingFocus } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { drawnState, holdRedraws } from '../hold-redraws.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { InstructionsFollower } from '../project-instructions/follow-instructions.ts';
import type { RepositoryFollower } from '../project-instructions/follow-repositories.ts';
import type { MemoryFollower } from '../project-memory/follow-memory.ts';
import type { SharedFolderFollower } from '../project-shared-files/follow-shared-folder.ts';
import type { RepositoryStateFollower } from '../repository-state/follow-states.ts';
import { createReadiness } from './readiness.ts';
import { repositoryAsks } from './parts/ask-repository.ts';
import { stripContent, type StripActions } from './parts/draw.ts';

export interface WorkspaceStripOptions extends Omit<
  StripActions,
  'retry' | 'followRepository' | 'useSetup' | 'retrySetup'
> {
  api: Pick<AriadneBridge, 'call'>;
  /** Each project's instructions, as the host tells them. */
  instructions: Pick<InstructionsFollower, 'get' | 'load' | 'onChange'>;
  /** Each project's memory, as the host tells it. */
  memory: Pick<MemoryFollower, 'get' | 'load' | 'onChange'>;
  /** Each project's shared folder, as the host tells it. */
  shared: Pick<SharedFolderFollower, 'get' | 'load' | 'onChange'>;
  /** Each project's repositories' own instruction files. */
  repositories: Pick<
    RepositoryFollower,
    'get' | 'load' | 'onChange' | 'follow'
  >;
  /** Each project's repositories as on disk, and their setup commands. */
  repositoryStates: Pick<
    RepositoryStateFollower,
    'get' | 'load' | 'onChange' | 'setSetup' | 'runSetup'
  >;
  onError(error: unknown): void;
}

/**
 * Redraws `content`, keeping focus on the element with the same key. A fix
 * that did its job is gone: the keyboard stays in the strip, on the tile it
 * fixed when there is one, or else on `heading`.
 */
function redrawKeepingFocus(
  content: HTMLElement,
  heading: HTMLElement,
  redraw: () => void,
): void {
  const hadFocus = content.contains(document.activeElement);
  const key = hadFocus
    ? (document.activeElement as HTMLElement).dataset['focusKey']
    : undefined;
  keepingFocus(content, redraw);
  if (!hadFocus || content.contains(document.activeElement)) return;
  const tile =
    key === 'tile:remake-shared'
      ? 'tile:shared'
      : /^(tile:(find|again):|fix:folderMissing:)/.test(key ?? '')
        ? 'tile:repositories'
        : undefined;
  const fixed = tile
    ? content.querySelector<HTMLElement>(`[data-focus-key="${tile}"]`)
    : null;
  (fixed ?? heading).focus();
}

export interface WorkspaceStrip {
  readonly element: HTMLElement;
  /** Shows `project`'s workspace, looking at its folders afresh. */
  show(project: Project): void;
  /** Follows a change to the project; looks again if its folders changed. */
  update(project: Project): void;
  /** Drops answers on their way and stops following the window's focus. */
  hide(): void;
  /** After a reconnect: looks at the folders again, if it shows. */
  refresh(): Promise<void>;
}

/**
 * The Workspace strip under a project's title: a tile for each part of
 * what agents work with (instructions, memory, shared files, repositories),
 * and while something stops them, **Ready to work** with each fix. It
 * keeps its own element, outside the home's redraws, and draws again only
 * when what it shows changed.
 */
export function createWorkspaceStrip({
  api,
  instructions,
  memory,
  shared,
  repositories,
  repositoryStates,
  onError,
  ...actions
}: WorkspaceStripOptions): WorkspaceStrip {
  let project: Project | undefined;
  let found: ProjectWorkspace | undefined;
  let failed: string | undefined;
  /** The folders last looked at, to look again only when they change. */
  let lookedAt = '';
  let shown = false;
  /** A look on its way, which a window focus meanwhile doesn't repeat. */
  let looking = false;
  const loads = latestAnswer(() => shown);
  const drawn = drawnState();
  const around = {
    current: () => project?.id,
    shown: () => shown,
    draw: () => draw(),
  };
  const readiness = createReadiness({ api, repositoryStates, around, onError });
  const context = contextLoads({ instructions, memory, shared }, around);
  const asks = repositoryAsks(repositories, () => project?.id, draw, onError);
  const { heading, content, element } = stripElements();
  const held = holdRedraws(content, () => draw());

  async function load(): Promise<void> {
    const p = project;
    if (!p) return;
    lookedAt = foldersKey(p);
    // Files change on disk as folders do: read them on the same looks.
    asks.load(p.id);
    context.sharing.load(p.id);
    readiness.load(p.id);
    const asked = loads.ask();
    looking = true;
    try {
      const answer = await api.call('projects.workspace', { projectId: p.id });
      if (asked.stale()) return;
      found = answer;
      failed = undefined;
    } catch (error) {
      if (asked.stale()) return;
      failed = errorText(error);
    } finally {
      if (!asked.stale()) looking = false;
    }
    draw();
  }

  /** Looks again when the window comes back (a branch may have changed), unless a look is on its way. */
  const onFocus = () => {
    if (!looking) load().catch(onError);
  };

  /** Shows `next`, forgetting what was found for another project. */
  function take(next: Project): void {
    if (project?.id !== next.id) {
      found = undefined;
      failed = undefined;
    }
    project = next;
  }

  const stripActions: StripActions = {
    ...actions,
    followRepository: asks.answer,
    ...readiness.actions,
    retry: () => void refresh().catch(onError),
  };

  /** Looks at the folders again, and at what the home's tiles say, if shown. */
  async function refresh(): Promise<void> {
    if (!shown) return;
    if (project) context.loadPages(project.id);
    await load();
  }

  function draw(): void {
    const p = project;
    if (!shown || !p || held()) return;
    const state = {
      project: p,
      found,
      failed,
      ...context.states(p.id),
      repositories: repositories.get(p.id),
      ...readiness.state(p),
    };
    if (!drawn.changed(state)) return;
    redrawKeepingFocus(content, heading, () =>
      content.replaceChildren(...stripContent(state, stripActions)),
    );
  }

  return {
    element,
    show(next) {
      if (!shown) window.addEventListener('focus', onFocus);
      if (!shown) context.each((each) => each.follow());
      asks.follow();
      readiness.follow();
      shown = true;
      take(next);
      draw();
      load().catch(onError);
      context.loadPages(next.id);
    },
    update(next) {
      if (!shown) return;
      if (project?.id !== next.id) context.loadPages(next.id);
      take(next);
      if (foldersKey(next) !== lookedAt) load().catch(onError);
      draw();
    },
    hide() {
      shown = false;
      looking = false;
      readiness.unfollow();
      window.removeEventListener('focus', onFocus);
      context.each((each) => each.unfollow());
      asks.unfollow();
      loads.drop();
    },
    refresh,
  };
}

/** The linked folders as the strip looks at them: when they change, it looks again. */
const foldersKey = (p: Project) =>
  JSON.stringify([
    p.id,
    p.folders.map((folder) => [folder.path, folder.missing]),
  ]);

/** The strip's section, its heading and where its content goes. */
function stripElements() {
  const heading = el('h2', { textContent: 'Workspace', tabIndex: -1 });
  heading.id = 'workspace-title';
  const content = el('div');
  const element = el('section', { className: 'home-section workspace' });
  element.setAttribute('aria-labelledby', heading.id);
  element.append(heading, content);
  return { heading, content, element };
}

/** The loads of the shown project's instructions, memory and shared folder. */
function contextLoads(
  followers: Pick<WorkspaceStripOptions, 'instructions' | 'memory' | 'shared'>,
  around: { current: () => string | undefined; draw: () => void },
) {
  const { instructions, memory, shared } = followers;
  const told = projectLoads(instructions, around);
  const remembered = projectLoads(memory, around);
  const sharing = projectLoads(shared, around);
  return {
    sharing,
    each: (run: (loads: ProjectLoads) => void) =>
      [told, remembered, sharing].forEach(run),
    /** Loads the project's instructions and memory. */
    loadPages(id: string) {
      told.load(id);
      remembered.load(id);
    },
    /** What the strip shows of them for project `id`, and why any failed. */
    states: (id: string) => ({
      instructions: instructions.get(id),
      instructionsFailed: told.failed(),
      memory: memory.get(id),
      memoryFailed: remembered.failed(),
      shared: shared.get(id),
      sharedFailed: sharing.failed(),
    }),
  };
}

/** Loads of one thing the host keeps per project, for the shown project. */
type ProjectLoads = ReturnType<typeof projectLoads>;

/**
 * Loads of the shown project's instructions or memory, keeping why the
 * last one failed so the tile can say so instead of Checking… for ever.
 */
function projectLoads<T extends { projectId: string }>(
  follower: {
    load(projectId: string): Promise<void>;
    onChange(listener: (state: T) => void): () => void;
  },
  { current, draw }: { current: () => string | undefined; draw: () => void },
): {
  load(projectId: string): void;
  failed(): string | undefined;
  /** Draws on each change to the shown project's, until `unfollow`. */
  follow(): void;
  unfollow(): void;
} {
  let failed: { projectId: string; why: string } | undefined;
  let stop: (() => void) | undefined;
  return {
    follow() {
      stop ??= follower.onChange((state) => {
        if (state.projectId === current()) draw();
      });
    },
    unfollow() {
      stop?.();
      stop = undefined;
    },
    load(projectId) {
      follower.load(projectId).then(
        () => {
          if (failed?.projectId === projectId) failed = undefined;
          draw();
        },
        (error: unknown) => {
          failed = { projectId, why: errorText(error) };
          draw();
        },
      );
    },
    failed: () =>
      failed !== undefined && failed.projectId === current()
        ? failed.why
        : undefined,
  };
}
