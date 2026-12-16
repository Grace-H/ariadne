import type { Project, ProjectRepositoryStates } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { fetchRepositoriesCommand } from './fetch-command.ts';
import { state } from './test-state.ts';

const project = (id: string, archivedAt: string | null = null) =>
  ({ id, name: `Project ${id}`, archivedAt }) as Project;

function setup(repositories = [state()]) {
  const calls: string[] = [];
  const notices: string[] = [];
  const errors: unknown[] = [];
  const answer = (behind = 0): ProjectRepositoryStates => ({
    projectId: 'a',
    git: true,
    repositories: repositories.map((each) => ({ ...each, behind })),
  });
  const shell = {
    connected: true,
    projects: [project('a'), project('b', '2026-12-01T00:00:00.000Z')],
    selectedProject: 'a' as string | undefined,
    api: {
      call: vi.fn((method: string) => {
        calls.push(method);
        return Promise.resolve(
          method === 'repositories.fetch' ? answer(2) : answer(),
        );
      }),
    },
    showNotice: (text: string) => notices.push(text),
    showError: (error: unknown) => errors.push(error),
  };
  return { shell: shell as never, plain: shell, calls, notices, errors };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Fetch repositories in Ctrl+K', () => {
  it('fetches each repository with a remote and says how far behind they are', async () => {
    const t = setup([state(), state({ root: '/code/art', name: 'art' })]);
    const command = fetchRepositoriesCommand(t.shell);
    expect(command.enabled?.()).toBe(true);
    command.run();
    await settle();
    expect(t.calls).toEqual([
      'repositories.state',
      'repositories.fetch',
      'repositories.fetch',
    ]);
    expect(t.notices).toEqual([
      'Fetching 2 repositories…',
      'Fetched 2 repositories: 4 commits to catch up.',
    ]);
  });

  it('says so when no repository has a remote', async () => {
    const t = setup([state({ remote: false })]);
    fetchRepositoriesCommand(t.shell).run();
    await settle();
    expect(t.calls).toEqual(['repositories.state']);
    expect(t.notices).toEqual([
      'Project a has no repository with a remote to fetch.',
    ]);
  });

  it('is off without a project, for an archived one or without the host', () => {
    const t = setup();
    const command = fetchRepositoriesCommand(t.shell);
    t.plain.selectedProject = 'b';
    expect(command.enabled?.()).toBe(false);
    t.plain.selectedProject = undefined;
    expect(command.enabled?.()).toBe(false);
    t.plain.selectedProject = 'a';
    t.plain.connected = false;
    expect(command.enabled?.()).toBe(false);
  });

  it('reports a failed fetch as an error', async () => {
    const t = setup();
    t.plain.api.call.mockImplementation((method: string) =>
      method === 'repositories.fetch'
        ? Promise.reject(new Error('no access'))
        : Promise.resolve({
            projectId: 'a',
            git: true,
            repositories: [state()],
          }),
    );
    fetchRepositoriesCommand(t.shell).run();
    await settle();
    expect(t.errors).toHaveLength(1);
  });
});
