// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { Picker } from '../picker/picker.ts';
import { flush, PROJECT, setup } from './runs-test-setup.ts';

describe('the new run form begins from the project’s defaults', () => {
  it('begins from the project’s defaults: agent, model, permissions', async () => {
    const t = setup({
      defaults: {
        harness: 'codex',
        model: 'gpt-big',
        permissionMode: 'plan',
        queue: false,
      },
    });
    await t.view.show({ start: { projectId: PROJECT, prompt: 'Look around' } });
    await flush();
    expect(t.q<Picker>('.new-run-harness').value).toBe('codex');
    expect(t.q<Picker>('.new-run-model').value).toBe('gpt-big');
    expect(t.q<Picker>('.new-run-mode').value).toBe('plan');
    t.q<HTMLFormElement>('.new-run').requestSubmit();
    await flush();
    await flush();
    expect(t.calls.find((c) => c.method === 'runs.start')?.params).toEqual({
      projectId: PROJECT,
      prompt: 'Look around',
      harness: 'codex',
      model: 'gpt-big',
      permissionMode: 'plan',
    });
  });

  it('keeps what the user changed for this run through a redraw', async () => {
    const t = setup({
      defaults: {
        harness: 'claude',
        model: null,
        permissionMode: 'plan',
        queue: false,
      },
    });
    await t.view.show({ start: { projectId: PROJECT, prompt: 'Look around' } });
    await flush();
    t.q<Picker>('.new-run-mode').value = 'ask';
    // The projects arrive again, as they do on any change to one.
    t.view.projectsChanged();
    await flush();
    expect(t.q<Picker>('.new-run-mode').value).toBe('ask');
  });

  it('adds a run to the queue by default when the project does, keeping Start now beside it', async () => {
    const t = setup({
      defaults: {
        harness: 'claude',
        model: null,
        permissionMode: 'acceptEdits',
        queue: true,
      },
    });
    await t.view.show({ start: { projectId: PROJECT, prompt: 'Tidy up' } });
    await flush();
    expect(t.q('.new-run-start').textContent).toBe('Add to queue');
    expect(t.q('.new-run-queue').textContent).toBe('Start now');
    t.q<HTMLFormElement>('.new-run').requestSubmit();
    await flush();
    await flush();
    const starts = () => t.calls.filter((c) => c.method === 'runs.start');
    expect(starts()[0]?.params).toMatchObject({ queue: true });
    t.q<HTMLTextAreaElement>('.new-run-prompt').value = 'Right now';
    t.q('.new-run-queue').click();
    await flush();
    await flush();
    expect(starts()[1]?.params).not.toHaveProperty('queue');
  });
});
