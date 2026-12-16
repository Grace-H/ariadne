import { describe, expect, it, vi } from 'vitest';
import { askable } from './ask-guard.ts';

describe('askable', () => {
  it('lets a question in when nothing is edited or on its way', () => {
    const notice = vi.fn();
    expect(askable({ editing: undefined, sending: false }, notice)).toBe(true);
    expect(notice).not.toHaveBeenCalled();
  });

  it('refuses while a question is edited, and says why', () => {
    const notice = vi.fn();
    expect(askable({ editing: 2, sending: false }, notice)).toBe(false);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('editing'));
  });

  it('refuses while a question is still being sent', () => {
    const notice = vi.fn();
    expect(askable({ editing: undefined, sending: true }, notice)).toBe(false);
    expect(notice).toHaveBeenCalledWith(expect.stringContaining('being sent'));
  });
});
