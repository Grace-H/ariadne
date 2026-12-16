// @vitest-environment happy-dom
import type {
  ProjectRepositoryStates,
  RepositorySetup,
  SetupResult,
} from '@ariadne/contracts';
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
const ROOT = '/code/game';

const withSetup = (
  setup: Partial<RepositorySetup>,
): ProjectRepositoryStates => ({
  projectId: GAME.id,
  git: true,
  repositories: [
    state({
      setup: {
        command: null,
        suggested: null,
        copy: [],
        candidates: [],
        ...setup,
      },
    }),
  ],
});

function mount(first: ProjectRepositoryStates) {
  document.body.replaceChildren();
  const root = document.createElement('div');
  document.body.append(root);
  let known = first;
  const listeners = new Set<(state: ProjectRepositoryStates) => void>();
  const saved: { command: string | null; copy: string[] }[] = [];
  const ran: string[] = [];
  const hold: { result?: SetupResult; release: () => void } = {
    release: () => {},
  };
  const follower: RepositoryStateFollower = {
    get: () => known,
    load: vi.fn(() => Promise.resolve()),
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    fetch: () => Promise.resolve(),
    setBranchStart: () => Promise.resolve(),
    setSetup: (_id, _root, change) => {
      const next = { ...known.repositories[0]!.setup, ...change };
      saved.push({ command: next.command, copy: next.copy });
      known = withSetup(next);
      for (const listener of listeners) listener(known);
      return Promise.resolve();
    },
    runSetup: (_id, repository) => {
      ran.push(repository);
      return new Promise((resolve) => {
        hold.release = () =>
          resolve(
            hold.result ?? { command: 'pnpm install', ok: true, output: '' },
          );
      });
    },
  };
  const notices: { text: string; undo?: () => void }[] = [];
  const focused: string[] = [];
  const context = {
    repositoryStates: follower,
    showNotice: (text: string, action?: { run(): void }) =>
      notices.push({ text, ...(action ? { undo: () => action.run() } : {}) }),
    onError: vi.fn(),
    redraw: () => draw(),
    focus: (key: string) => focused.push(key),
  } as unknown as ProjectSettingsContext;
  const part = repositoryStateGroup.mount(context);
  const draw = () =>
    keepingFocus(root, () => root.replaceChildren(...part.draw(GAME)));
  part.show?.();
  draw();
  return { root, saved, ran, hold, notices, focused, context };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const field = (root: HTMLElement, key: string) =>
  root.querySelector<HTMLInputElement>(`[data-focus-key="${key}"]`)!;
const press = (root: HTMLElement, key: string) =>
  root.querySelector<HTMLButtonElement>(`button[data-focus-key="${key}"]`)!;

afterEach(() => document.body.replaceChildren());

describe('Settings › Projects › Repositories › Setup', () => {
  it('saves the setup command when the field is left, and clears it when emptied', async () => {
    const t = mount(withSetup({}));
    const command = field(t.root, `setup-command:${ROOT}`);
    command.value = ' pnpm install ';
    command.dispatchEvent(new Event('change'));
    await settle();
    expect(t.saved).toEqual([{ command: 'pnpm install', copy: [] }]);
    const again = field(t.root, `setup-command:${ROOT}`);
    expect(again.value).toBe('pnpm install');
    again.value = '';
    again.dispatchEvent(new Event('change'));
    await settle();
    expect(t.saved.at(-1)).toEqual({ command: null, copy: [] });
  });

  it('suggests the lock file’s command and uses it on a press', async () => {
    const t = mount(
      withSetup({
        suggested: {
          file: 'pnpm-lock.yaml',
          command: 'pnpm install --frozen-lockfile',
        },
      }),
    );
    expect(t.root.textContent).toContain('pnpm-lock.yaml');
    press(t.root, `setup-use:${ROOT}`).click();
    await settle();
    expect(t.saved).toEqual([
      { command: 'pnpm install --frozen-lockfile', copy: [] },
    ]);
    // Once it is the command, it is not suggested again.
    expect(press(t.root, `setup-use:${ROOT}`)).toBeNull();
  });

  it('runs the command with a busy button and shows what it printed', async () => {
    const t = mount(withSetup({ command: 'pnpm install' }));
    t.hold.result = {
      command: 'pnpm install',
      ok: false,
      output: 'registry down',
    };
    const run = () => press(t.root, `setup-run:${ROOT}`);
    run().click();
    expect(t.ran).toEqual([ROOT]);
    expect(run().textContent).toBe('Running…');
    run().click();
    expect(t.ran).toHaveLength(1);
    t.hold.release();
    await settle();
    expect(t.root.textContent).toContain('it failed');
    expect(t.root.textContent).toContain('registry down');
    expect(t.root.querySelector('[role="alert"]')).not.toBeNull();
    expect(t.focused).toContain(`setup-run:${ROOT}`);
  });

  it('cannot run without a command', () => {
    const t = mount(withSetup({}));
    expect(press(t.root, `setup-run:${ROOT}`).disabled).toBe(true);
  });

  it('adds a file to copy, by name or from those found, and refuses a bad path', async () => {
    const t = mount(withSetup({ candidates: ['.env.local'] }));
    const add = field(t.root, `setup-add:${ROOT}`);
    add.value = '../outside';
    add.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }),
    );
    expect(add.getAttribute('aria-invalid')).toBe('true');
    expect(t.saved).toEqual([]);
    add.value = '.env';
    add.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }),
    );
    await settle();
    expect(t.saved).toEqual([{ command: null, copy: ['.env'] }]);
    expect(t.root.textContent).toContain('.env');
    press(t.root, `setup-candidate:${ROOT}:.env.local`).click();
    await settle();
    expect(t.saved.at(-1)).toEqual({
      command: null,
      copy: ['.env', '.env.local'],
    });
  });

  it('removes a file with Undo, keeping the keyboard in the list’s field', async () => {
    const t = mount(withSetup({ copy: ['.env', '.npmrc'] }));
    press(t.root, `setup-remove:${ROOT}:.env`).click();
    await settle();
    expect(t.saved.at(-1)).toEqual({ command: null, copy: ['.npmrc'] });
    expect(t.focused).toContain(`setup-add:${ROOT}`);
    expect(t.notices.at(-1)?.text).toBe('Stopped copying .env.');
    t.notices.at(-1)!.undo!();
    await settle();
  });

  it('says plainly when there is nothing to copy yet', () => {
    const t = mount(withSetup({}));
    expect(t.root.textContent).toContain('Git leaves files like .env out');
  });

  it('marks typing that is not saved yet, so a redraw waits for it', async () => {
    const t = mount(withSetup({ command: 'pnpm install' }));
    const command = field(t.root, `setup-command:${ROOT}`);
    command.value = 'pnpm i';
    command.dispatchEvent(new Event('input'));
    expect(command.dataset['typed']).toBe('true');
    command.value = 'pnpm install';
    command.dispatchEvent(new Event('input'));
    expect(command.dataset['typed']).toBe('false');
    command.value = 'npm ci';
    command.dispatchEvent(new Event('input'));
    command.dispatchEvent(new Event('change'));
    expect(command.dataset['typed']).toBeUndefined();
    await settle();
    const add = field(t.root, `setup-add:${ROOT}`);
    add.value = '.env';
    add.dispatchEvent(new Event('input'));
    expect(add.dataset['typed']).toBe('true');
  });

  it('says a file is in the list already, and keeps what was typed', async () => {
    const t = mount(withSetup({ copy: ['.env'] }));
    const add = field(t.root, `setup-add:${ROOT}`);
    add.value = '.env';
    add.dispatchEvent(new Event('input'));
    add.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }),
    );
    expect(add.getAttribute('aria-invalid')).toBe('true');
    expect(add.dataset['typed']).toBe('true');
    expect(t.saved).toEqual([]);
  });
});
