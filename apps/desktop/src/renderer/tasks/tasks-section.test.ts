// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import type { Picker } from '../picker/picker.ts';
import type { SettingsContext } from '../settings/settings-section.ts';
import { tasksSection } from './tasks-section.ts';

describe('Settings > Tasks', () => {
  it('shows the archive setting once loaded and saves a new choice', async () => {
    const calls: string[] = [];
    const api = {
      call: vi.fn((method: string, params: unknown) => {
        calls.push(method);
        if (method === 'tasks.archiveAfter') return Promise.resolve('quarter');
        return Promise.resolve((params as { after: string }).after);
      }),
      onHostEvent: vi.fn(),
    };
    const root = document.createElement('div');
    document.body.append(root);
    const part =
      tasksSection.mount(root, {
        api,
        connected: () => true,
        onError: vi.fn(),
      } as unknown as SettingsContext) ?? {};
    const picker = root.querySelector<Picker>('#archive-done-tasks')!;
    expect(picker.disabled).toBe(true);
    part.show?.();
    await vi.waitFor(() => expect(picker.value).toBe('quarter'));
    expect(picker.disabled).toBe(false);
    picker.value = 'week';
    picker.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(calls).toContain('tasks.setArchiveAfter'));
    expect(api.call).toHaveBeenLastCalledWith('tasks.setArchiveAfter', {
      after: 'week',
    });
    expect(picker.value).toBe('week');
  });
});
