import { type ReviewOutput, type ReviewScript } from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { latestAnswer } from '../../latest-answer.ts';
import { createMenuButton } from '../../menu-button.ts';
import type { RunsContext } from './context.ts';

export function reviewCommands(context: RunsContext) {
  const { element, pick, menu, stop, retry, status, output } = commandPanel(
    () => {
      if (current && last)
        send(
          context.api.call('runs.stopCommand', {
            id: current,
            token: last.token,
          }),
          'Stopping…',
        );
    },
    () => load(current),
  );
  const loads = latestAnswer();
  const writes = latestAnswer();
  let current: string | undefined;
  let scripts: ReviewScript[] = [];
  let last: ReviewOutput | null = null;
  const picker = createMenuButton({
    button: pick,
    menu,
    floating: true,
    label: 'Project commands',
    choices: () =>
      scripts.map(({ name, command }) => ({
        name,
        label: name + ' · ' + command,
      })),
    choose: ({ name }) => {
      if (!current) return;
      pick.focus();
      send(
        context.api.call('runs.startCommand', { id: current, name }),
        'Starting…',
      );
    },
  });

  function draw() {
    const running = last?.status === 'running' || last?.status === 'stopping';
    const focused =
      element.contains(document.activeElement) &&
      document.activeElement !== output;
    if (running) picker.close();
    pick.hidden = running || !scripts.length;
    pick.disabled = false;
    stop.hidden = !running;
    stop.disabled = last?.status === 'stopping';
    stop.textContent = stop.disabled ? 'Stopping…' : 'Stop';
    if (focused) (stop.disabled ? status : running ? stop : pick).focus();
    showOutput({ status, output }, last, running, scripts.length > 0);
  }

  function send(request: Promise<ReviewOutput>, message: string) {
    const mine = writes.ask();
    status.textContent = message;
    status.focus();
    pick.disabled = stop.disabled = true;
    request.then(
      (result) => {
        if (mine.stale()) return;
        last = result;
        draw();
      },
      (error: unknown) => {
        if (mine.stale()) return;
        context.onError(error);
        load(current);
      },
    );
  }

  context.api.onHostEvent((event) => {
    if (
      event.event !== 'run.command' ||
      event.data.runId !== current ||
      !context.connected
    )
      return;
    writes.drop();
    last = event.data.last;
    draw();
  });

  function load(id?: string) {
    current = id;
    picker.close();
    writes.drop();
    const mine = loads.ask();
    scripts = [];
    last = null;
    element.hidden = !id;
    retry.hidden = pick.hidden = stop.hidden = output.hidden = true;
    output.textContent = '';
    if (!id) return;
    if (!context.connected) {
      status.textContent = 'Reconnect to run or stop project commands.';
      return;
    }
    status.textContent = 'Loading project commands…';
    context.api.call('runs.commands', { id }).then(
      (result) => {
        if (mine.stale()) return;
        scripts = result.scripts;
        last ??= result.last;
        draw();
      },
      () => {
        if (mine.stale()) return;
        status.textContent = 'Could not load commands. Check the working copy.';
        retry.hidden = false;
      },
    );
  }

  return {
    element,
    show(runId?: string, reviewing = false) {
      const id = reviewing ? runId : undefined;
      if (id !== current) load(id);
    },
    reconnect: () => load(current),
  };
}

function commandPanel(halt: () => void, reload: () => void) {
  const pick = el('button', {
    type: 'button',
    className: 'small',
    textContent: 'Run command…',
  });
  const menu = el('div', { className: 'menu run-command-menu' });
  const stop = button('Stop', halt, { className: 'small' });
  const retry = button('Retry', reload, { className: 'small' });
  const status = el('span', { className: 'hint', tabIndex: -1 });
  status.setAttribute('role', 'status');
  const output = el('pre', { className: 'run-command-output', tabIndex: 0 });
  output.setAttribute('aria-label', 'Project command output');
  const element = el(
    'div',
    { hidden: true },
    el(
      'div',
      { className: 'run-review-actions' },
      pick,
      menu,
      stop,
      status,
      retry,
    ),
    output,
  );

  return { element, pick, menu, stop, retry, status, output };
}

function showOutput(
  { status, output }: { status: HTMLElement; output: HTMLElement },
  last: ReviewOutput | null,
  running: boolean,
  available: boolean,
) {
  status.textContent = last
    ? last.name + ' · ' + last.message
    : available
      ? 'Runs changed code in this working copy.'
      : 'No test or dev scripts in the original package.json.';
  const follow =
    output.scrollHeight - output.scrollTop - output.clientHeight < 16;
  output.hidden = !last;
  output.textContent =
    last?.output || (running ? 'Waiting for output…' : '(no output)');
  output.classList.toggle('run-output-error', last?.status === 'failed');
  if (follow) output.scrollTop = output.scrollHeight;
}
