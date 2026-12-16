// @vitest-environment happy-dom
import type { IdentitySetup, Project } from '@ariadne/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import {
  resetIdentities,
  useIdentitySetup,
} from '../identities/identity-setup.ts';
import { testProject } from '../project-settings/fake-projects-host.ts';
import { openNewProject } from './new-project-dialog.ts';

const identity = (id: string, name: string) =>
  ({
    id,
    name,
    connections: {},
  }) as unknown as IdentitySetup['identities'][number];
const IDENTITY = identity('00000000-0000-4000-b000-000000000001', 'Work');
const OTHER = identity('00000000-0000-4000-b000-000000000002', 'Personal');

function setup(options: { projects?: Project[]; refuse?: boolean } = {}) {
  const opener = document.createElement('button');
  document.body.append(opener);
  const calls: { method: string; params: unknown }[] = [];
  const created: { project: Project; clone: boolean }[] = [];
  const errors: unknown[] = [];
  const picked = { paths: ['/code/game'] };
  const dialog = openNewProject({
    api: {
      call: ((method: string, params: { name: string }) => {
        calls.push({ method, params });
        if (options.refuse) return Promise.reject(new Error('Name taken'));
        return Promise.resolve(testProject(params.name));
      }) as never,
      pickFolders: () => Promise.resolve(picked.paths),
    },
    projects: () => options.projects ?? [],
    opener,
    onCreated: (project, next) => created.push({ project, clone: next.clone }),
    onError: (error) => errors.push(error),
  });
  const q = <T extends HTMLElement>(selector: string) =>
    document.querySelector<T>(selector)!;
  const press = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('.dialog button')]
      .find((each) => each.textContent === name)!
      .click();
  const type = (value: string) => {
    const input = q<HTMLInputElement>('.new-project-name input');
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return { dialog, opener, calls, created, errors, q, press, type, settle };
}

afterEach(() => {
  document.body.innerHTML = '';
  resetIdentities();
});

describe('New project', () => {
  it('asks for a name first, with the keyboard in its field', () => {
    const t = setup();
    expect(t.q('.dialog-title').textContent).toBe('Name your project');
    expect(document.activeElement).toBe(t.q('.new-project-name input'));
    expect(t.q('.new-project-step').textContent).toBe('Step 1 of 2');
    // Software is what it starts from, as in Settings.
    expect(t.q('.kind-field').textContent).toContain('Software');
  });

  it('will not go on without a name, and says so', () => {
    const t = setup();
    t.press('Next');
    expect(t.q('.dialog-title').textContent).toBe('Name your project');
    expect(t.q('[role="alert"]').textContent).toBe(
      'Give the project a name first.',
    );
    t.type('Ember');
    // The reminder goes once there is a name.
    expect(t.q<HTMLElement>('[role="alert"]').hidden).toBe(true);
    t.press('Next');
    expect(t.q('.dialog-title').textContent).toBe('Where does the work live?');
  });

  it('goes on with Enter in the name field', () => {
    const t = setup();
    t.type('Ember');
    t.q('.new-project-name input').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    expect(t.q('.dialog-title').textContent).toBe('Where does the work live?');
  });

  it('makes a project with no code from two steps', async () => {
    const t = setup();
    t.type('  Book  ');
    t.press('Next');
    t.press('Create project');
    await t.settle();
    expect(t.calls).toEqual([
      {
        method: 'projects.create',
        params: { name: 'Book', icon: '', kind: 'software', folders: [] },
      },
    ]);
    expect(t.created.map((each) => each.clone)).toEqual([false]);
    expect(document.querySelector('.dialog')).toBeNull();
  });

  it('links the folders chosen, and lets one be removed', async () => {
    const t = setup();
    t.type('Game');
    t.press('Next');
    t.q<HTMLInputElement>('input[value="link"]').click();
    t.press('Choose folder…');
    await t.settle();
    expect(t.q('.new-project-path').textContent).toBe('/code/game');
    t.press('Remove');
    expect(document.querySelector('.new-project-path')).toBeNull();
    t.press('Choose folder…');
    await t.settle();
    t.press('Create project');
    await t.settle();
    expect(t.calls[0]?.params).toMatchObject({ folders: ['/code/game'] });
  });

  it('says a clone comes next, and keeps the answers on Back', async () => {
    const t = setup();
    t.type('Game');
    t.press('Next');
    t.q<HTMLInputElement>('input[value="clone"]').click();
    t.press('Back');
    expect(t.q<HTMLInputElement>('.new-project-name input').value).toBe('Game');
    t.press('Next');
    expect(t.q<HTMLInputElement>('input[value="clone"]').checked).toBe(true);
    t.press('Create project');
    await t.settle();
    expect(t.created.map((each) => each.clone)).toEqual([true]);
  });

  it('asks who it works as only when there is more than one identity', () => {
    useIdentitySetup({ identities: [IDENTITY], defaultId: IDENTITY.id });
    const one = setup();
    expect(one.q('.new-project-step').textContent).toBe('Step 1 of 2');
    one.dialog.close();
    useIdentitySetup({
      identities: [IDENTITY, OTHER],
      defaultId: IDENTITY.id,
    });
    const two = setup();
    expect(two.q('.new-project-step').textContent).toBe('Step 1 of 3');
  });

  it('starts its instructions from another project when told to', async () => {
    const other = testProject('Game');
    const t = setup({ projects: [other] });
    expect(t.q('.new-project-step').textContent).toBe('Step 1 of 3');
    t.type('Sequel');
    t.press('Next');
    t.press('Next');
    expect(t.q('.dialog-title').textContent).toBe('How does work start?');
    t.q<HTMLInputElement>('input[value="copy"]').click();
    t.press('Create project');
    await t.settle();
    expect(t.calls[0]?.params).toMatchObject({ instructionsFrom: other.id });
  });

  it('keeps the dialog and the answers when the host refuses', async () => {
    const t = setup({ refuse: true });
    t.type('Ember');
    t.press('Next');
    t.press('Create project');
    await t.settle();
    expect(t.q('[role="alert"]').textContent).toBe('Name taken');
    expect(t.created).toEqual([]);
    // The button is back, with the keyboard on it.
    expect(document.activeElement?.textContent).toBe('Create project');
  });

  it('cancels with Escape, giving the keyboard back', () => {
    const t = setup();
    t.q('.dialog').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    expect(document.querySelector('.dialog')).toBeNull();
    expect(document.activeElement).toBe(t.opener);
    expect(t.calls).toEqual([]);
  });
});
