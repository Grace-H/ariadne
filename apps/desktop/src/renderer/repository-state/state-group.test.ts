// @vitest-environment happy-dom
import type { ProjectRepositoryStates } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepingFocus } from '../dom.ts';
import { testProject } from '../project-settings/fake-projects-host.ts';
import type { ProjectSettingsContext } from '../project-settings/group.ts';
import type { RepositoryStateFollower } from './follow-states.ts';
import { repositoryStateGroup } from './state-group.ts';
import { state } from './test-state.ts';

const GAME = testProject('Game', {
  folders: [{ path: '/code/game', missing: false }],
});

const states = (
  repositories = [state()],
  git = true,
): ProjectRepositoryStates => ({
  projectId: GAME.id,
  repositories,
  git,
});

function setup(first?: ProjectRepositoryStates) {
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  let known = first;
  const listeners = new Set<(state: ProjectRepositoryStates) => void>();
  const tell = (next: ProjectRepositoryStates) => {
    known = next;
    for (const listener of listeners) listener(next);
  };
  const fetches: string[] = [];
  const starts: string[] = [];
  const failures: { fetch?: Error } = {};
  let release = () => {};
  const follower: RepositoryStateFollower = {
    get: () => known,
    load: vi.fn(() => Promise.resolve()),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    fetch: (_id, repository) => {
      fetches.push(repository);
      return new Promise<void>((resolve, reject) => {
        release = () =>
          failures.fetch
            ? reject(failures.fetch)
            : (tell(
                states([
                  state({ behind: 4, fetchedAt: new Date().toISOString() }),
                ]),
              ),
              resolve());
      });
    },
    setBranchStart: (_id, repository, start) => {
      starts.push(`${repository}:${start}`);
      tell(states([state({ branchStart: start })]));
      return Promise.resolve();
    },
    setSetup: () => Promise.resolve(),
    runSetup: () => Promise.resolve({ command: '', ok: true, output: '' }),
  };
  const notices: string[] = [];
  const context = {
    repositoryStates: follower,
    showNotice: (text: string) => notices.push(text),
    onError: vi.fn(),
    redraw: () => draw(),
  } as unknown as ProjectSettingsContext;
  const part = repositoryStateGroup.mount(context);
  const draw = () =>
    keepingFocus(root, () => root.replaceChildren(...part.draw(GAME)));
  part.show?.();
  draw();
  return {
    root,
    follower,
    tell,
    fetches,
    starts,
    notices,
    failures,
    release: () => release(),
    part,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const text = (root: HTMLElement) => root.textContent ?? '';

afterEach(() => document.body.replaceChildren());

describe('Settings › Projects › Repositories', () => {
  it('looks at the repositories, then shows each one’s state', () => {
    const t = setup();
    expect(text(t.root)).toContain('Looking at the repositories…');
    expect(t.follower.load).toHaveBeenCalledWith(GAME.id);
    t.tell(states([state({ ahead: 1, behind: 2, changes: 3 })]));
    const row = text(t.root);
    expect(row).toContain('game');
    expect(row).toContain('On feature/x · Default branch main');
    expect(row).toContain('2 behind, 1 ahead of origin/main');
    expect(row).toContain('3 files with uncommitted changes');
    expect(row).toContain('Not fetched yet');
  });

  it('says what to do with no repository and without Git', () => {
    expect(text(setup(states([])).root)).toContain('Link one, or clone');
    expect(text(setup(states([], false)).root)).toContain(
      'Git is not installed',
    );
  });

  it('fetches with a busy button, shows what it brought, and keeps the keyboard on it', async () => {
    const t = setup(states());
    const fetch = () =>
      t.root.querySelector<HTMLButtonElement>(
        'button[data-focus-key="fetch:/code/game"]',
      )!;
    fetch().focus();
    fetch().click();
    expect(t.fetches).toEqual(['/code/game']);
    expect(fetch().textContent).toBe('Fetching…');
    expect(fetch().getAttribute('aria-disabled')).toBe('true');
    // Pressing again meanwhile starts nothing more.
    fetch().click();
    expect(t.fetches).toHaveLength(1);
    t.release();
    await settle();
    expect(text(t.root)).toContain('4 behind of origin/main');
    expect(fetch().textContent).toBe('Fetch');
    expect(document.activeElement).toBe(fetch());
  });

  it('says why a fetch failed', async () => {
    const t = setup(states());
    t.failures.fetch = new Error('Couldn’t fetch game: no access');
    t.root.querySelector<HTMLButtonElement>('button[data-focus-key]')!.click();
    t.release();
    await settle();
    expect(t.notices).toEqual(['Couldn’t fetch game: no access']);
    expect(
      t.root.querySelector<HTMLButtonElement>('button[data-focus-key]')!
        .disabled,
    ).toBe(false);
  });

  it('has no Fetch for a repository without a remote', () => {
    const t = setup(states([state({ remote: false, comparedWith: null })]));
    const fetch = t.root.querySelector<HTMLButtonElement>(
      'button[data-focus-key="fetch:/code/game"]',
    )!;
    expect(fetch.disabled).toBe(true);
    expect(text(t.root)).toContain('No remote: nothing to fetch from');
  });

  it('saves where new branches start on a pick', async () => {
    const t = setup(states());
    const start = t.root.querySelector<HTMLButtonElement>(
      '[data-focus-key="branch-start:/code/game"]',
    ) as HTMLButtonElement & { value: string };
    expect(start.value).toBe('default');
    start.value = 'current';
    start.dispatchEvent(new Event('change'));
    await settle();
    expect(t.starts).toEqual(['/code/game:current']);
  });
});
