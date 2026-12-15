// @vitest-environment happy-dom
import {
  DEFAULT_STATUSES,
  type Project,
  type ProjectTaskStatus,
} from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectSettingsContext } from '../project-settings/group.ts';
import { testProject } from '../project-settings/fake-projects-host.ts';
import { statusesGroup } from './statuses-group.ts';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The group mounted over a host that keeps one project's statuses. */
function setup(initial: readonly ProjectTaskStatus[] = []) {
  document.body.replaceChildren();
  const project: Project = testProject('Game');
  let stored: ProjectTaskStatus[] = initial.map((s) => ({
    ...s,
    projectId: project.id,
  }));
  const calls: { method: string; params: unknown }[] = [];
  const notices: { text: string; run?: () => void }[] = [];
  let seq = 0;
  const call = (method: string, params: Record<string, unknown> = {}) => {
    calls.push({ method, params });
    switch (method) {
      case 'taskStatuses.list':
        return Promise.resolve(stored);
      case 'taskStatuses.customize':
        stored = DEFAULT_STATUSES.map((s) => ({
          ...s,
          id: `s-${s.id}`,
          projectId: project.id,
        }));
        return Promise.resolve(stored);
      case 'taskStatuses.create': {
        seq += 1;
        const made = {
          id: `new-${seq}`,
          projectId: project.id,
          name: params.name as string,
          color: 'gray',
          kind: params.kind,
        } as ProjectTaskStatus;
        stored = [...stored, made];
        return Promise.resolve(made);
      }
      case 'taskStatuses.update':
        stored = stored.map((s) =>
          s.id === params.id ? { ...s, ...params } : s,
        );
        return Promise.resolve(stored.find((s) => s.id === params.id));
      case 'taskStatuses.remove': {
        const status = stored.find((s) => s.id === params.id)!;
        stored = stored.filter((s) => s.id !== params.id);
        return Promise.resolve({ status, index: 0, taskIds: ['t1'] });
      }
      default:
        return Promise.resolve(stored);
    }
  };
  const root = document.createElement('div');
  document.body.append(root);
  const context = {
    api: { call, onHostEvent: () => () => {} },
    showNotice: (text: string, action?: { run: () => void }) =>
      notices.push({ text, ...(action ? { run: action.run } : {}) }),
    onError: vi.fn(),
    focus: vi.fn(),
    redraw: () => redraw(),
  } as unknown as ProjectSettingsContext;
  const part = statusesGroup.mount(context);
  const redraw = () => root.replaceChildren(...part.draw(project));
  part.show?.();
  redraw();
  const q = <T extends HTMLElement>(selector: string) =>
    root.querySelector<T>(selector)!;
  return { root, q, calls, notices, context, project, stored: () => stored };
}

describe('Task statuses settings', () => {
  it('offers to customise a project that uses the built-in statuses', async () => {
    const s = setup();
    expect(s.root.textContent).toContain('Loading statuses');
    await settle();
    expect(s.root.textContent).toContain('uses To do, Doing and Done');
    s.q('[data-focus-key="statuses:customize"]').click();
    await settle();
    const titles = [...s.root.querySelectorAll('.status-group-title')].map(
      (t) => t.textContent,
    );
    expect(titles).toEqual([
      'Backlog',
      'Unstarted',
      'Started',
      'Completed',
      'Cancelled',
    ]);
    expect(s.root.querySelectorAll('.status-row')).toHaveLength(3);
  });

  it('adds a status to a group, then renames it', async () => {
    const s = setup(DEFAULT_STATUSES);
    await settle();
    s.q('[data-focus-key="statuses:add:backlog"]').click();
    await settle();
    expect(s.stored().map((x) => x.name)).toContain('New status');
    const name = s.q<HTMLInputElement>(
      '[data-focus-key="statuses:name:new-1"]',
    );
    name.value = 'Ideas';
    name.dispatchEvent(new Event('change'));
    await settle();
    expect(s.stored().find((x) => x.id === 'new-1')?.name).toBe('Ideas');
  });

  it('asks where the tasks go before removing, and offers Undo', async () => {
    const s = setup(DEFAULT_STATUSES);
    await settle();
    s.q('[data-focus-key="statuses:add:started"]').click();
    await settle();
    s.q('[data-focus-key="statuses:remove:new-1"]').click();
    expect(s.root.textContent).toContain(
      'Move the tasks that are New status to',
    );
    s.q('[data-focus-key="statuses:confirm:new-1"]').click();
    await settle();
    expect(s.calls.map((c) => c.method)).toContain('taskStatuses.remove');
    expect(s.notices[0]?.text).toBe(
      'Removed the status New status. 1 task moved.',
    );
    s.notices[0]?.run?.();
    await settle();
    expect(s.calls.map((c) => c.method)).toContain('taskStatuses.restore');
  });

  it('keeps the last status a project needs', async () => {
    const s = setup(DEFAULT_STATUSES);
    await settle();
    const only = s.q<HTMLButtonElement>(
      '[data-focus-key="statuses:remove:doing"]',
    );
    expect(only.disabled).toBe(true);
  });
});
