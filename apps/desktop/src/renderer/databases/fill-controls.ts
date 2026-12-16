import {
  canFill,
  type FillProgress,
  type FillRequest,
  type Property,
  type PropertyValue,
} from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { latestAnswer } from '../latest-answer.ts';
import { createPicker } from '../picker/picker.ts';

export interface FillMenu {
  api: Pick<AriadneBridge, 'call'>;
  undo?: { rowId: string; expected: PropertyValue } | undefined;
}

/** The menu follows the job only while open. Closing it leaves the host working. */
export function fillControls(property: Property, menu: FillMenu | undefined) {
  if (!menu || !canFill(property.type)) return;
  const { api, undo } = menu;
  const latest = latestAnswer();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { prompt, refresh } = fields();
  const status = el('p', { className: 'fill-status', role: 'status' });
  const start = button(
    'Fill all rows',
    () => {
      if (!prompt.value.trim()) {
        status.textContent = 'Enter a prompt first.';
        prompt.focus();
        return;
      }
      run({
        action: 'start',
        setup: { prompt: prompt.value, refresh: refresh.value === 'auto' },
      });
    },
    { className: 'small primary' },
  );
  const stop = button('Stop', () => run({ action: 'stop' }), {
    className: 'small',
  });
  const clear = button('Remove AI fill', () => run({ action: 'clear' }), {
    className: 'small quiet',
  });
  const back = button(
    'Undo fill for this row',
    () => {
      if (undo) run({ action: 'undo', ...undo });
    },
    { className: 'small' },
  );
  back.hidden = !undo;
  const panel = el(
    'div',
    { className: 'property-menu-confirm', hidden: true },
    prompt,
    refresh,
    status,
    el('div', { className: 'fill-buttons' }, clear, stop, start),
  );
  const open = button(
    'AI fill…',
    () => {
      open.hidden = true;
      panel.hidden = false;
      prompt.disabled = true;
      start.disabled = true;
      run({ action: 'status' }, true);
    },
    { className: 'menu-item property-menu-item fill-open' },
  );
  function focusAction(
    action: FillRequest['action'],
    load: boolean,
    leavingStop: boolean,
  ) {
    if (load || action !== 'status') {
      if (start.hidden) stop.focus();
      else prompt.focus();
    } else if (leavingStop && stop.hidden) start.focus();
  }
  function run(request: FillRequest, load = false) {
    clearTimeout(timer);
    const asked = latest.ask();
    if (load) status.textContent = 'Loading…';
    api
      .call('databases.fill', { propertyId: property.id, request })
      .then((progress) => {
        if (asked.stale()) return;
        const leavingStop = document.activeElement === stop;
        if (request.action === 'undo') {
          back.hidden = true;
          panel.hidden = false;
          open.hidden = true;
        }
        if (load || ['clear', 'stop', 'undo'].includes(request.action)) {
          prompt.value = progress.setup?.prompt ?? '';
          refresh.value = progress.setup?.refresh ? 'auto' : 'manual';
        }
        stop.hidden = !progress.running && !progress.setup?.refresh;
        stop.textContent = progress.running ? 'Stop' : 'Stop refresh';
        start.hidden = progress.running;
        start.disabled = false;
        prompt.disabled = progress.running;
        clear.hidden = progress.running || !progress.setup;
        refresh.toggleAttribute('disabled', progress.running);
        status.textContent = progressText(progress);
        if (progress.running)
          timer = setTimeout(() => run({ action: 'status' }), 500);
        focusAction(request.action, load, leavingStop);
      })
      .catch((error: unknown) => {
        if (asked.stale()) return;
        panel.hidden = false;
        open.hidden = true;
        status.textContent = errorText(error);
        prompt.disabled = false;
        start.disabled = false;
      });
  }
  return {
    element: el('div', { className: 'property-menu' }, back, open, panel),
    close() {
      latest.drop();
      clearTimeout(timer);
    },
  };
}

function fields() {
  const prompt = el('textarea', {
    className: 'field small',
    rows: 3,
    maxLength: 2000,
    placeholder: 'Summarise this row in one sentence',
  });
  prompt.setAttribute('aria-label', 'AI fill prompt');
  const refresh = createPicker({
    label: 'Refresh',
    className: 'field small',
    value: 'manual',
    choices: [
      { value: 'manual', text: 'Only when I ask' },
      { value: 'auto', text: 'Refresh when a row changes' },
    ],
  });

  return { prompt, refresh };
}

function progressText({
  total,
  processed,
  changed,
  message,
  setup,
}: FillProgress) {
  const count = total
    ? `${processed} of ${total} rows checked. ${changed} changed.`
    : '';
  return (
    [count, message].filter(Boolean).join(' ') ||
    (setup
      ? 'Ready to fill all rows.'
      : 'Replaces values in all rows, including filtered rows.')
  );
}
