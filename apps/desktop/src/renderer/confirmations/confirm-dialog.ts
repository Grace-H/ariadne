import type { Confirmation } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { el } from '../dom.ts';
import { followHost, type FollowHostApi } from '../follow-host.ts';
import { latestAnswer } from '../latest-answer.ts';
import { modalDialog, setOthersInert } from '../modal.ts';

type ConfirmApi = Pick<AriadneBridge, 'call'> & FollowHostApi;

/**
 * The questions an agent or the assistant raises before it removes something
 * for good (#1614), shown as a dialog in whichever window is open. The
 * default is Keep: Enter, Escape and a click outside all say no. Only a click
 * on the red button says yes, and that click is the user's own answer, which
 * the model has no way to send.
 */
export function createConfirmations(api: ConfirmApi): void {
  const parts = layout();
  const { backdrop, title, detail, asker, more, keep, remove, problem } = parts;
  document.body.append(backdrop);
  /** The question on show; a redraw never swaps it under the user. */
  let shown: Confirmation | undefined;
  let queue: Confirmation[] = [];
  let busy = false;
  /** Where the keyboard goes back to when the last question is answered. */
  let opener: HTMLElement | null = null;
  const lists = latestAnswer();

  function apply(next: Confirmation[]): void {
    lists.drop();
    queue = next;
    render();
  }

  function render(): void {
    const first = queue.find((q) => q.id === shown?.id) ?? queue[0];
    if (!first) {
      if (!backdrop.hidden) hide();
      shown = undefined;
      return;
    }
    if (backdrop.hidden) {
      const active = document.activeElement;
      opener = active instanceof HTMLElement ? active : null;
      backdrop.hidden = false;
      setOthersInert(backdrop, true);
    }
    if (shown?.id !== first.id) {
      shown = first;
      busy = false;
      problem.hidden = true;
      title.textContent = first.title;
      detail.textContent = first.detail;
      asker.textContent = `${first.asker} asks. Nothing is removed until you click ${first.action}.`;
      remove.textContent = first.action;
      keep.focus();
    }
    const others = queue.length - 1;
    more.hidden = others <= 0;
    more.textContent = `${others} more ${others === 1 ? 'question waits' : 'questions wait'}.`;
  }

  function hide(): void {
    backdrop.hidden = true;
    setOthersInert(backdrop, false);
    if (opener?.isConnected) opener.focus();
    opener = null;
  }

  function answer(allow: boolean): void {
    const asked = shown;
    // A question that arrives while the user types takes focus on Keep, so a
    // stray key can only decline.
    if (!asked || busy) return;
    busy = true;
    api.call('confirmations.answer', { id: asked.id, allow }).then(
      () => {
        // The host's change event drops it; do not wait for it to move on.
        apply(queue.filter((q) => q.id !== asked.id));
      },
      () => {
        // Offline or refused: the question is still there to answer again.
        busy = false;
        problem.hidden = false;
      },
    );
  }

  keep.addEventListener('click', () => answer(false));
  remove.addEventListener('click', () => answer(true));
  backdrop.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    answer(false);
  });
  // A click outside the dialog is no answer: only the buttons answer.

  followHost(api, {
    load: () => {
      const asked = lists.ask();
      api.call('confirmations.list').then(
        ({ confirmations }) => {
          if (!asked.stale()) apply(confirmations);
        },
        () => undefined,
      );
    },
  });
  api.onHostEvent((event) => {
    if (event.event === 'confirmations.changed')
      apply(event.data.confirmations);
  });
}

function layout() {
  const title = el('h2', { className: 'dialog-title', id: 'confirm-title' });
  const detail = el('p', { className: 'confirm-detail' });
  const asker = el('p', { className: 'hint' });
  const more = el('p', { className: 'hint' });
  more.hidden = true;
  const problem = el('p', {
    className: 'hint',
    textContent: 'Your answer did not get through. Try again.',
  });
  problem.setAttribute('role', 'alert');
  problem.hidden = true;
  const keep = el('button', { type: 'button', textContent: 'Keep it' });
  const remove = el('button', { type: 'button', className: 'danger confirm' });
  const backdrop = modalDialog(
    title.id,
    title,
    detail,
    asker,
    more,
    problem,
    el('div', { className: 'dialog-actions' }, keep, remove),
  );
  backdrop.classList.add('confirm-backdrop');
  const box = backdrop.querySelector('.dialog');
  box?.setAttribute('role', 'alertdialog');
  box?.setAttribute('aria-describedby', 'confirm-detail');
  detail.id = 'confirm-detail';
  return { backdrop, title, detail, asker, more, keep, remove, problem };
}
