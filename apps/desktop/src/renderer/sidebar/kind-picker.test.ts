// @vitest-environment happy-dom
import { PROJECT_KIND_INFO } from '@ariadne/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createKindPicker, DEFAULT_KIND } from './kind-picker.ts';

describe('the kind picker', () => {
  it('starts on Software and says what the kind sets up', () => {
    const picker = createKindPicker();
    expect(picker.kind()).toBe(DEFAULT_KIND);
    expect(picker.element.textContent).toContain(
      PROJECT_KIND_INFO.software.summary,
    );
  });

  it('changes the hint with the kind and tells who listens', () => {
    const onChange = vi.fn();
    const picker = createKindPicker({ onChange });
    picker.set('board-game');
    expect(picker.kind()).toBe('board-game');
    expect(picker.element.textContent).toContain(
      PROJECT_KIND_INFO['board-game'].summary,
    );
    expect(onChange).not.toHaveBeenCalled();
  });
});
