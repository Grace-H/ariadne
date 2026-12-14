// @vitest-environment happy-dom
import { TaskTemplate } from '@ariadne/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { chooseTaskTemplate } from './choose.ts';
import { editTemplate } from './editor.ts';

const projectId = crypto.randomUUID();
const points = crypto.randomUUID();
const label = crypto.randomUUID();
const template = TaskTemplate.parse({
  id: crypto.randomUUID(),
  projectId,
  name: 'Bug',
  prefix: 'Bug: ',
  description: 'Steps',
  priority: 'high',
  labels: [label],
  fieldValues: { [points]: 0 },
  checklist: ['Reproduce', 'Verify'],
});
afterEach(() => document.body.replaceChildren());

it('duplicates the values without the original id, and preserves the draft on failure', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('Offline'));
  const { form } = editTemplate({
    template,
    projectId,
    duplicate: true,
    save,
    cancel: vi.fn(),
    fields: [
      { id: points, name: 'Points', projectId, type: 'number', choices: [] },
    ],
    labels: [{ id: label, name: 'Bug', color: 'red' }],
  });
  document.body.append(form);
  form.requestSubmit();
  await vi.waitFor(() => expect(form.textContent).toContain('Offline'));
  expect(save).toHaveBeenCalledWith({
    projectId,
    name: 'Copy of Bug',
    prefix: 'Bug: ',
    description: 'Steps',
    priority: 'high',
    status: 'todo',
    labels: [label],
    fieldValues: { [points]: 0 },
    checklist: ['Reproduce', 'Verify'],
  });
  expect(form.querySelector('input')?.value).toBe('Copy of Bug');
  expect(
    form.querySelector('button[type=submit]')?.hasAttribute('disabled'),
  ).toBe(false);
});

it('opens the new task without refocusing the previous title and stops listening', async () => {
  const stop = vi.fn();
  const created = vi.fn();
  const call = vi
    .fn()
    .mockResolvedValueOnce([{ id: projectId, name: 'Game', archivedAt: null }])
    .mockResolvedValueOnce([template])
    .mockResolvedValueOnce({ id: 'new' });
  const opener = document.createElement('textarea');
  document.body.append(opener);
  opener.focus();
  chooseTaskTemplate({
    api: { call, onHostEvent: () => stop },
    selected: projectId,
    created,
  });
  await vi.waitFor(() => expect(document.body.textContent).toContain('Bug: '));
  const form = document.querySelector('form')!;
  form.querySelector('input')!.focus();
  form.querySelector('input')!.value = 'Crash';
  form.requestSubmit();
  await vi.waitFor(() => expect(created).toHaveBeenCalledWith({ id: 'new' }));
  expect(call).toHaveBeenLastCalledWith('taskTemplates.apply', {
    projectId,
    id: template.id,
    title: 'Crash',
  });
  expect(stop).toHaveBeenCalledOnce();
  expect(document.activeElement).not.toBe(opener);
});

it('cancels the editor with Esc without leaving the page behind it', () => {
  const cancel = vi.fn();
  const { form } = editTemplate({
    template,
    projectId,
    duplicate: false,
    save: vi.fn(),
    cancel,
    fields: [],
    labels: [],
  });
  const behind = vi.fn();
  document.body.addEventListener('keydown', behind);
  document.body.append(form);
  form
    .querySelector('input')!
    .dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  expect(cancel).toHaveBeenCalledOnce();
  expect(behind).not.toHaveBeenCalled();
  document.body.removeEventListener('keydown', behind);
});

it('keeps the chosen template and the typed title when a host event reloads the list', async () => {
  const other = TaskTemplate.parse({
    id: crypto.randomUUID(),
    projectId,
    name: 'Chore',
  });
  let notify: (event: unknown) => void = () => {};
  const call = vi.fn((method: string) =>
    Promise.resolve(
      method === 'projects.list'
        ? [{ id: projectId, name: 'Game', archivedAt: null }]
        : [other, template],
    ),
  );
  chooseTaskTemplate({
    api: {
      call,
      onHostEvent: (listener: (event: unknown) => void) => {
        notify = listener;
        return () => {};
      },
    } as never,
    selected: projectId,
    created: vi.fn(),
  });
  await vi.waitFor(() => expect(document.body.textContent).toContain('Chore'));
  const form = document.querySelector('form')!;
  const [title] = [...form.querySelectorAll('input')].slice(-1);
  const picker = form.querySelectorAll<HTMLButtonElement>('.field')[1]!;
  picker.value = template.id;
  picker.dispatchEvent(new Event('change'));
  title!.value = 'Half typed';
  title!.focus();
  notify({ event: 'taskTemplates.changed', data: { projectId } });
  await vi.waitFor(() => expect(call).toHaveBeenCalledTimes(4));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(title!.value).toBe('Half typed');
  expect(document.activeElement).toBe(title);
  expect(picker.value).toBe(template.id);
  expect(picker.disabled).toBe(false);
});
