import type { AgentRun } from '@ariadne/contracts';
import { button, el } from '../../dom.ts';
import { latestAnswer } from '../../latest-answer.ts';
import type { RunsContext } from './context.ts';

/**
 * **Retry setup** (#1081): shown for a run that stopped because its copy's
 * setup command failed. The run goes back in the queue with its prompt and
 * sets up again; the agent has heard nothing yet.
 */
export function createSetupRetry(
  context: RunsContext,
  changed: (run: AgentRun) => void,
  focusReply: () => void,
) {
  const answers = latestAnswer();
  let shown: AgentRun | undefined;
  let busy = false;
  const retry = button('Retry setup', () => void act(), {
    className: 'small primary',
  });
  const element = el(
    'div',
    { className: 'run-setup-retry', hidden: true },
    el('span', {
      textContent:
        'Fix the setup command in Settings › Projects › Repositories if it needs it, then try again.',
    }),
    retry,
  );

  function update(): void {
    retry.disabled = busy || !context.connected;
    if (busy) retry.setAttribute('aria-disabled', 'true');
    else retry.removeAttribute('aria-disabled');
    retry.textContent = busy ? 'Retrying…' : 'Retry setup';
  }

  async function act(): Promise<void> {
    if (!shown || busy) return;
    const { id } = shown;
    const mine = answers.ask();
    busy = true;
    update();
    try {
      const run = await context.api.call('runs.retrySetup', { id });
      if (!mine.stale()) changed(run);
    } catch (error) {
      if (!mine.stale()) context.onError(error);
    } finally {
      if (!mine.stale()) {
        busy = false;
        update();
      }
    }
  }

  return {
    element,
    render(run: AgentRun): void {
      if (shown?.id !== run.id) {
        // Another run: an answer on its way belongs to the first.
        answers.drop();
        busy = false;
      }
      shown = run;
      const needed = run.status === 'failed' && run.setup === 'failed';
      const hadFocus = element.contains(document.activeElement);
      element.hidden = !needed;
      update();
      // The press queued the run: keep the keyboard in the pane.
      if (!needed && hadFocus) focusReply();
    },
  };
}
