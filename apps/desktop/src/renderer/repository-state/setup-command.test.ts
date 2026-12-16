import type { Project } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { runSetupCommand } from './setup-command.ts';
import { state } from './test-state.ts';

const project = (id: string, archivedAt: string | null = null) =>
  ({ id, name: `Project ${id}`, archivedAt }) as Project;
const withCommand = (fields = {}) =>
  state({
    setup: {
      command: 'pnpm install',
      suggested: null,
      copy: [],
      candidates: [],
    },
    ...fields,
  });

function setup(repositories = [withCommand()], ok = true) {
  const calls: string[] = [];
  const notices: string[] = [];
  const errors: unknown[] = [];
  const shell = {
    connected: true,
    projects: [project('a'), project('b', '2026-12-01T00:00:00.000Z')],
    selectedProject: 'a' as string | undefined,
    api: {
      call: vi.fn((method: string, params: { root?: string }) => {
        calls.push(`${method}${params.root ? ` ${params.root}` : ''}`);
        return Promise.resolve(
          method === 'repositories.state'
            ? { projectId: 'a', git: true, repositories }
            : { command: 'pnpm install', ok, output: '' },
        );
      }),
    },
    showNotice: (text: string) => notices.push(text),
    showError: (error: unknown) => errors.push(error),
  };
  return { shell, calls, notices, errors };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Run repository setup in Ctrl+K', () => {
  it('runs the setup of each repository that has one and says it worked', async () => {
    const t = setup([
      withCommand(),
      state({ root: '/code/plain', name: 'plain' }),
      withCommand({ root: '/code/art', name: 'art' }),
    ]);
    runSetupCommand(t.shell as never).run();
    await settle();
    expect(t.calls).toEqual([
      'repositories.state',
      'repositories.runSetup /code/game',
      'repositories.runSetup /code/art',
    ]);
    expect(t.notices.at(-1)).toBe('Set up 2 repositories.');
  });

  it('names the repository that failed, and where to see why', async () => {
    const t = setup([withCommand()], false);
    runSetupCommand(t.shell as never).run();
    await settle();
    expect(t.notices.at(-1)).toContain('Setting up failed for game');
    expect(t.notices.at(-1)).toContain('Settings › Projects › Repositories');
  });

  it('says what to do when no repository has a command', async () => {
    const t = setup([state()]);
    runSetupCommand(t.shell as never).run();
    await settle();
    expect(t.notices).toEqual([
      'Project a has no repository with a setup command: write one in Settings › Projects › Repositories.',
    ]);
  });

  it('is off for an archived project and while the host is away', () => {
    const t = setup();
    const command = runSetupCommand(t.shell as never);
    expect(command.enabled?.()).toBe(true);
    t.shell.selectedProject = 'b';
    expect(command.enabled?.()).toBe(false);
    t.shell.selectedProject = 'a';
    t.shell.connected = false;
    expect(command.enabled?.()).toBe(false);
  });

  it('does not start a second setup while one works, and reports an error', async () => {
    const t = setup();
    t.shell.api.call.mockRejectedValueOnce(new Error('offline'));
    const command = runSetupCommand(t.shell as never);
    command.run();
    expect(command.enabled?.()).toBe(false);
    command.run();
    await settle();
    expect(t.errors).toHaveLength(1);
    expect(command.enabled?.()).toBe(true);
  });
});
