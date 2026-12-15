// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { attachFiles } from './attach-files.ts';

function setup() {
  const input = document.createElement('textarea');
  const area = document.createElement('div');
  area.append(input);
  const add = vi.fn();
  attachFiles(input, area, add);
  return { input, area, add };
}

function event(type: string, data: object) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(
    e,
    type === 'paste' ? 'clipboardData' : 'dataTransfer',
    {
      value: data,
    },
  );
  return e;
}

const file = new File(['x'], 'a.png', { type: 'image/png' });

describe('attachFiles', () => {
  it('takes pasted files but leaves pasted text alone', () => {
    const { input, add } = setup();
    const text = event('paste', { getData: () => 'hello', files: [file] });
    input.dispatchEvent(text);
    expect(add).not.toHaveBeenCalled();
    expect(text.defaultPrevented).toBe(false);
    const pasted = event('paste', { getData: () => '', files: [file] });
    input.dispatchEvent(pasted);
    expect(add).toHaveBeenCalledWith([file]);
    expect(pasted.defaultPrevented).toBe(true);
  });
  it('marks the area while files are dragged over and takes dropped files', () => {
    const { area, add } = setup();
    area.dispatchEvent(event('dragover', { types: ['Files'] }));
    expect(area.dataset['dropping']).toBe('');
    area.dispatchEvent(event('drop', { types: ['Files'], files: [file] }));
    expect(area.dataset['dropping']).toBeUndefined();
    expect(add).toHaveBeenCalledWith([file]);
  });
  it('ignores drags that carry no files', () => {
    const { area, add } = setup();
    area.dispatchEvent(event('dragover', { types: ['text/plain'] }));
    area.dispatchEvent(event('drop', { types: ['text/plain'], files: [] }));
    expect(area.dataset['dropping']).toBeUndefined();
    expect(add).not.toHaveBeenCalled();
  });
});
