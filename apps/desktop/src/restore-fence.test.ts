import { describe, expect, it } from 'vitest';
import { RestoreFence } from './restore-fence.ts';

describe('RestoreFence', () => {
  it('refuses windows’ calls during a restore, but lets them follow it', () => {
    const fence = new RestoreFence();
    expect(fence.allows('pages.update')).toBe(true);
    fence.set(true);
    expect(fence.allows('pages.update')).toBe(false);
    expect(fence.allows('tasks.create')).toBe(false);
    expect(fence.allows('backups.status')).toBe(true);
    fence.set(false);
    expect(fence.allows('pages.update')).toBe(true);
  });
});
