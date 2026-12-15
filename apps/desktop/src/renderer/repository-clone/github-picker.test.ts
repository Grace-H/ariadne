// @vitest-environment happy-dom
import type { GitHubRepositories, GitHubRepository } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGitHubPicker, filterRepositories } from './github-picker.ts';

const repo = (
  fullName: string,
  fields: Partial<GitHubRepository> = {},
): GitHubRepository => ({
  fullName,
  url: `https://github.com/${fullName}`,
  isPrivate: false,
  pushedAt: '2026-12-01T10:00:00.000Z',
  description: '',
  ...fields,
});

const answer = (
  fields: Partial<GitHubRepositories> = {},
): GitHubRepositories => ({
  status: 'ok',
  message: '',
  note: '',
  identityName: 'Work',
  identityId: 'id-1',
  login: 'work',
  repositories: [],
  ...fields,
});

function setup(first: GitHubRepositories | Error) {
  const picked: string[] = [];
  const events = { back: 0, identities: 0 };
  const calls: GitHubRepositories[] = [];
  let next: GitHubRepositories | Error = first;
  const picker = createGitHubPicker({
    api: {
      call: (method: string) => {
        expect(method).toBe('repositories.githubList');
        return next instanceof Error
          ? Promise.reject(next)
          : Promise.resolve(next);
      },
    } as never,
    project: { id: 'p' },
    isOpen: () => true,
    pick: (repository) => picked.push(repository.fullName),
    back: () => events.back++,
    openIdentities: () => events.identities++,
  });
  document.body.append(...picker.fields);
  const status = () =>
    document.querySelector('#clone-github-status')?.textContent;
  const rows = () => [...document.querySelectorAll('button.github-repo')];
  const type = (text: string) => {
    picker.search.value = text;
    picker.search.dispatchEvent(new Event('input'));
  };
  return {
    picker,
    picked,
    events,
    calls,
    status,
    rows,
    type,
    again(result: GitHubRepositories | Error) {
      next = result;
    },
  };
}

afterEach(() => document.body.replaceChildren());

describe('filterRepositories', () => {
  const all = [
    repo('acme/game', { description: 'A platformer' }),
    repo('me/notes'),
  ];

  it('keeps those whose name or description holds every word', () => {
    expect(filterRepositories(all, '').length).toBe(2);
    expect(filterRepositories(all, 'GAME').map((r) => r.fullName)).toEqual([
      'acme/game',
    ]);
    expect(filterRepositories(all, 'acme platform').length).toBe(1);
    expect(filterRepositories(all, 'acme notes')).toEqual([]);
  });
});

describe('the GitHub repository picker', () => {
  it('says it is loading, then lists the repositories with private ones marked', async () => {
    const t = setup(
      answer({
        repositories: [
          repo('acme/game', { isPrivate: true, description: 'A platformer' }),
          repo('me/notes', { pushedAt: null }),
        ],
      }),
    );
    t.picker.load();
    expect(t.status()).toBe('Loading your repositories…');
    await vi.waitFor(() => expect(t.rows().length).toBe(2));
    expect(t.status()).toBe('2 repositories of work.');
    expect(t.rows()[0]?.textContent).toContain('Private');
    expect(t.rows()[0]?.textContent).toContain('A platformer');
    expect(t.rows()[1]?.textContent).toContain('Empty');
  });

  it('filters as you type without replacing the field, and Enter picks the first match', async () => {
    const t = setup(
      answer({ repositories: [repo('acme/game'), repo('me/notes')] }),
    );
    t.picker.load();
    await vi.waitFor(() => expect(t.rows().length).toBe(2));
    t.picker.search.focus();
    t.type('notes');
    expect(document.activeElement).toBe(t.picker.search);
    expect(t.rows().length).toBe(1);
    t.type('zzz');
    expect(t.status()).toBe('No repository matches “zzz”.');
    t.type('notes');
    t.picker.search.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(t.picked).toEqual(['me/notes']);
  });

  it('moves between rows with the arrow keys and back to the field', async () => {
    const t = setup(
      answer({ repositories: [repo('acme/game'), repo('me/notes')] }),
    );
    t.picker.load();
    await vi.waitFor(() => expect(t.rows().length).toBe(2));
    const key = (target: Element, name: string) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: name, bubbles: true }),
      );
    key(t.picker.search, 'ArrowDown');
    expect(document.activeElement).toBe(t.rows()[0]);
    key(t.rows()[0]!, 'ArrowDown');
    expect(document.activeElement).toBe(t.rows()[1]);
    key(t.rows()[1]!, 'ArrowUp');
    key(t.rows()[0]!, 'ArrowUp');
    expect(document.activeElement).toBe(t.picker.search);
  });

  it('says so when the account has no repositories', async () => {
    const t = setup(answer());
    t.picker.load();
    await vi.waitFor(() =>
      expect(t.status()).toBe('work has no repositories on GitHub.'),
    );
  });

  it('offers Sign in as … when GitHub is signed out', async () => {
    const t = setup(
      answer({
        status: 'signed-out',
        message: 'GitHub is not signed in as work.',
      }),
    );
    t.picker.load();
    await vi.waitFor(() =>
      expect(t.status()).toBe('GitHub is not signed in as work.'),
    );
    const signIn = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Sign in as Work',
    )!;
    signIn.click();
    expect(t.events.identities).toBe(1);
  });

  it('says what failed and tries again', async () => {
    const t = setup(new Error('offline'));
    t.picker.load();
    await vi.waitFor(() =>
      expect(t.status()).toMatch(/Could not load the repositories/),
    );
    t.again(answer({ repositories: [repo('acme/game')] }));
    [...document.querySelectorAll('button')]
      .find((b) => b.textContent === 'Try again')!
      .click();
    await vi.waitFor(() => expect(t.rows().length).toBe(1));
    expect(
      document.querySelector('.github-picker-action')?.children.length,
    ).toBe(0);
  });

  it('adds the note about what the list leaves out', async () => {
    const t = setup(
      answer({ note: 'Could not list acme.', repositories: [repo('me/a')] }),
    );
    t.picker.load();
    await vi.waitFor(() =>
      expect(t.status()).toBe('1 repository of work. Could not list acme.'),
    );
  });

  it('clicking a row picks it', async () => {
    const t = setup(answer({ repositories: [repo('me/a')] }));
    t.picker.load();
    await vi.waitFor(() => expect(t.rows().length).toBe(1));
    (t.rows()[0] as HTMLElement).click();
    expect(t.picked).toEqual(['me/a']);
  });

  it('drops the old list while a retry is loading', async () => {
    const t = setup(answer({ repositories: [repo('me/a')] }));
    t.picker.load();
    await vi.waitFor(() => expect(t.rows().length).toBe(1));
    t.again(new Error('offline'));
    t.picker.load();
    t.type('a');
    expect(t.rows().length).toBe(0);
    await vi.waitFor(() =>
      expect(t.status()).toMatch(/Could not load the repositories/),
    );
  });

  it('goes back on Escape without closing the dialog', () => {
    const t = setup(answer());
    const outer = vi.fn();
    document.body.addEventListener('keydown', outer);
    t.picker.search.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(t.events.back).toBe(1);
    expect(outer).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', outer);
  });

  it('ignores an answer that lands after it was left', async () => {
    const t = setup(answer({ repositories: [repo('acme/game')] }));
    t.picker.load();
    t.picker.dispose();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(t.rows().length).toBe(0);
  });
});
