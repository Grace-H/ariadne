// @vitest-environment happy-dom
import type { RunEvent } from '@ariadne/contracts';
import { expect, it, vi } from 'vitest';
import { createTimeline } from './timeline.ts';

const common = {
  runId: '00000000-0000-4000-8000-0000000000a1',
  at: '2026-12-09T10:00:00.000Z',
};
function call(id: number, name = 'Read'): RunEvent {
  return {
    ...common,
    id,
    kind: 'tool',
    toolUseId: String(id),
    name,
    input: '{}',
  };
}
function output(
  id: number,
  callId: number,
  text: string,
  isError = false,
): RunEvent {
  return {
    ...common,
    id,
    kind: 'toolResult',
    toolUseId: String(callId),
    text,
    isError,
  };
}
function timeline() {
  return createTimeline(() => 'Claude', { row: vi.fn() });
}

it('folds consecutive calls, keeps messages separate and updates a group in place', () => {
  const t = timeline();
  t.append([call(1), output(2, 1, 'first'), call(3)]);
  const group = t.element.querySelector('button')!;
  expect(group.textContent).toBe('Read 2 files');
  expect(group.getAttribute('aria-expanded')).toBe('false');
  expect(t.element.querySelector('details')).toBeNull();
  group.click();
  expect(t.element.querySelectorAll('details')).toHaveLength(2);
  expect(t.element.textContent).toContain('first');
  t.append([
    call(4, 'Bash'),
    { ...common, id: 5, kind: 'text', text: 'done' },
    call(6),
  ]);
  expect(t.element.querySelector('button')).toBe(group);
  expect(group.textContent).toBe('3 tool calls');
  expect(group.getAttribute('aria-expanded')).toBe('true');
  group.click();
  expect(t.element.querySelectorAll('details')).toHaveLength(1);
  expect(t.element.textContent).toContain('done');
});

it('keeps an expanded group across older pages and splits out a late failure', () => {
  const t = timeline();
  t.append([call(3), call(4), call(5)]);
  t.element.querySelector('button')!.click();
  t.prepend([call(1), call(2)]);
  expect(t.element.querySelectorAll('details')).toHaveLength(5);
  t.element.querySelector('button')!.click();
  t.append([output(6, 3, 'denied', true)]);
  expect(t.element.querySelectorAll('.run-tool-group')).toHaveLength(2);
  expect(t.element.querySelectorAll('details')).toHaveLength(1);
  expect(t.element.querySelector('details')!.open).toBe(true);
  expect(t.element.querySelector('.run-output-error')!.textContent).toBe(
    'denied',
  );
});

it('folds only outputs beyond 20 lines and remembers Show all across group toggles', () => {
  const t = timeline();
  const lines = Array.from({ length: 20 }, (_, i) => String(i + 1)).join(
    '\r\n',
  );
  const long = lines + '\r\nlast';
  t.append([
    call(1),
    output(2, 1, lines + '\r\n'),
    output(3, 1, long),
    call(4),
  ]);
  const group = t.element.querySelector('button')!;
  group.click();
  const outputs = t.element.querySelectorAll('.run-output');
  expect(outputs[0]!.textContent).toBe(lines + '\r\n');
  expect(outputs[1]!.textContent).toBe(lines);
  const toggle = () =>
    t.element.querySelector<HTMLButtonElement>('details button')!;
  expect(toggle().textContent).toBe('Show all');
  toggle().click();
  expect(outputs[1]!.textContent).toBe(long);
  group.click();
  group.click();
  expect(toggle().textContent).toBe('Show less');
  toggle().click();
  expect(t.element.textContent).not.toContain('last');
  t.clear();
  t.append([call(1), output(3, 1, long), call(4)]);
  expect(t.element.querySelector('details')).toBeNull();
});

it('keeps focus on the group line when it is pressed, and moves it there when a collapse removes the focused call', () => {
  const t = timeline();
  document.body.append(t.element);
  try {
    const lines = Array.from({ length: 21 }, (_, i) => String(i + 1)).join(
      '\n',
    );
    t.append([call(1), output(2, 1, lines + '\nlast'), call(3)]);
    const group =
      t.element.querySelector<HTMLButtonElement>('.run-tool-group')!;
    group.focus();
    group.click();
    expect(t.element.querySelector('.run-tool-group')).toBe(group);
    expect(document.activeElement).toBe(group);
    // The Show all button is inside a call that the collapse removes.
    const showAll =
      t.element.querySelector<HTMLButtonElement>('details button')!;
    expect(showAll.textContent).toBe('Show all');
    showAll.focus();
    expect(document.activeElement).toBe(showAll);
    group.click();
    expect(t.element.querySelector('details')).toBeNull();
    expect(document.activeElement).toBe(
      t.element.querySelector('.run-tool-group'),
    );
  } finally {
    t.element.remove();
  }
});

it('keeps a call the user opened alone open when it joins a group', () => {
  const t = timeline();
  t.append([call(1)]);
  const details = t.element.querySelector('details')!;
  details.open = true;
  details.dispatchEvent(new Event('toggle'));
  t.append([call(2)]);
  const group = t.element.querySelector('.run-tool-group')!;
  expect(group.getAttribute('aria-expanded')).toBe('true');
  expect(t.element.querySelectorAll('details')).toHaveLength(2);
});

const setupEvent = (
  id: number,
  state: 'running' | 'done' | 'failed',
  output = '',
): RunEvent => ({
  ...common,
  id,
  kind: 'setup',
  command: 'pnpm install',
  state,
  output,
});

it('shows the setup step: running, done with its output behind a toggle, failed with it open', () => {
  const t = timeline();
  const setupRows = () => [
    ...t.element.querySelectorAll<HTMLElement>('li.run-setup'),
  ];
  t.append([setupEvent(1, 'running')]);
  expect(setupRows()[0]!.textContent).toBe(
    'Setting up the run’s copy with pnpm install…',
  );
  t.append([
    setupEvent(2, 'done', 'Packages: +12'),
    setupEvent(3, 'failed', 'ERR registry unreachable'),
  ]);
  const rows = setupRows();
  // The "setting up" row gives way to the row that says how it ended.
  expect(rows).toHaveLength(2);
  const done = rows[0]!.querySelector('details')!;
  expect(done.open).toBe(false);
  expect(done.textContent).toContain('Set up the run’s copy with pnpm install');
  expect(done.querySelector('pre')?.textContent).toBe('Packages: +12');
  expect(rows[1]!.classList.contains('run-setup-failed')).toBe(true);
  expect(rows[1]!.querySelector('details')).toBeNull();
  expect(rows[1]!.textContent).toContain('Setting up failed: pnpm install');
  expect(rows[1]!.querySelector('pre')?.textContent).toBe(
    'ERR registry unreachable',
  );
});
