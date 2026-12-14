import { describe, expect, it, vi } from 'vitest';
import { reloadAfterSave } from './reload-saved.ts';

const steps = (saved: boolean, keep = false) => ({
  flush: vi.fn(() => Promise.resolve(saved)),
  confirm: vi.fn(() => Promise.resolve(!keep)),
  reload: vi.fn(),
});

describe('reloadAfterSave', () => {
  it('reloads once the edits are saved, without asking', async () => {
    const s = steps(true);
    expect(await reloadAfterSave(new Set(), {}, s)).toBe(true);
    expect(s.confirm).not.toHaveBeenCalled();
    expect(s.reload).toHaveBeenCalledOnce();
  });

  it('lets the user keep the window when saving failed', async () => {
    const s = steps(false, true);
    expect(await reloadAfterSave(new Set(), {}, s)).toBe(false);
    expect(s.reload).not.toHaveBeenCalled();
  });

  it('reloads anyway when the user says so', async () => {
    const s = steps(false);
    expect(await reloadAfterSave(new Set(), {}, s)).toBe(true);
    expect(s.reload).toHaveBeenCalledOnce();
  });

  it('ignores a second request while the first waits', async () => {
    const waiting = new Set<object>();
    const key = {};
    const first = steps(true);
    const second = steps(true);
    const run = reloadAfterSave(waiting, key, first);
    expect(await reloadAfterSave(waiting, key, second)).toBe(false);
    await run;
    expect(second.flush).not.toHaveBeenCalled();
    expect(first.reload).toHaveBeenCalledOnce();
  });
});
