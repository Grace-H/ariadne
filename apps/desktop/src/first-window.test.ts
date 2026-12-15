import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWindowProblem, watchFirstWindow } from './first-window.ts';

const FIRST = { id: 'first' };
const OTHER = { id: 'other' };

function setup() {
  const contents = new EventEmitter();
  const reports = new EventEmitter();
  const changed = vi.fn();
  const first = watchFirstWindow<object>({
    contents,
    reports: {
      on: (listener) => reports.on('report', listener),
      off: (listener) => reports.off('report', listener),
    },
    isFirst: (event) => event === FIRST,
    changed,
    graceMs: 1000,
  });
  const report = (step: unknown, from: object = FIRST) =>
    reports.emit('report', from, step);
  return { contents, reports, changed, first, report };
}

afterEach(() => vi.useRealTimers());

describe('watchFirstWindow', () => {
  it('is usable only once the views are made and the workspace read', () => {
    vi.useFakeTimers();
    const { contents, first, report, reports } = setup();
    report({ step: 'shell' });
    contents.emit('did-finish-load');
    expect(first).toMatchObject({
      loaded: true,
      shell: true,
      workspace: false,
    });
    expect(firstWindowProblem(first)).toBe(
      'its window could not read your workspace',
    );
    // A slow but healthy workspace: no grace runs out once the views are made.
    vi.advanceTimersByTime(60_000);
    report({ step: 'workspace' });
    expect(first).toMatchObject({ workspace: true, failed: undefined });
    expect(firstWindowProblem(first)).toBeUndefined();
    // Done listening.
    expect(reports.listenerCount('report')).toBe(0);
  });

  it('takes views made a moment after the page counts as loaded', () => {
    vi.useFakeTimers();
    const { contents, first, report } = setup();
    contents.emit('did-finish-load');
    report({ step: 'shell' });
    vi.advanceTimersByTime(1000);
    expect(first).toMatchObject({ shell: true, failed: undefined });
  });

  it('fails a page that loaded without its script', () => {
    vi.useFakeTimers();
    const { contents, first, changed } = setup();
    contents.emit('did-finish-load');
    expect(first.failed).toBeUndefined();
    vi.advanceTimersByTime(1000);
    expect(first.failed).toBe(
      'its window loaded, but the app in it did not start',
    );
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('names the error that stopped the window from starting', () => {
    vi.useFakeTimers();
    const { contents, first, report } = setup();
    report({ step: 'error', message: 'TypeError: x is not a function' });
    contents.emit('did-finish-load');
    vi.advanceTimersByTime(1000);
    expect(first.failed).toBe(
      'its window failed to start (TypeError: x is not a function)',
    );
    // A late report cannot make it usable again.
    report({ step: 'shell' });
    report({ step: 'workspace' });
    expect(first.workspace).toBe(false);
  });

  it('keeps an error that the views survived from failing the start', () => {
    vi.useFakeTimers();
    const { contents, first, report } = setup();
    report({ step: 'error', message: 'a listener threw' });
    report({ step: 'shell' });
    contents.emit('did-finish-load');
    vi.advanceTimersByTime(5000);
    report({ step: 'workspace' });
    expect(first).toMatchObject({ workspace: true, failed: undefined });
  });

  it("ignores other windows' reports and malformed ones", () => {
    const { first, report } = setup();
    report({ step: 'shell' }, OTHER);
    report({ step: 'workspace' });
    report('shell');
    report({ step: 'ready' });
    expect(first).toMatchObject({ shell: false, workspace: false });
  });

  it('fails a page that did not load or a window that stopped', () => {
    const one = setup();
    one.contents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', '', true);
    expect(one.first.failed).toBe(
      'its window did not load (ERR_FILE_NOT_FOUND)',
    );
    const two = setup();
    two.contents.emit('render-process-gone', {}, { reason: 'crashed' });
    expect(two.first.failed).toBe('its window stopped (crashed)');
  });

  it('cuts a long error short', () => {
    vi.useFakeTimers();
    const { contents, first, report } = setup();
    report({ step: 'error', message: 'x'.repeat(5000) });
    contents.emit('did-finish-load');
    vi.advanceTimersByTime(1000);
    expect(first.failed!.length).toBeLessThan(400);
  });
});
