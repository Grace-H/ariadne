import {
  isRunLive,
  MISSING_RUN_FOLDER,
  type AgentRun,
} from '@ariadne/contracts';
import { armOnce } from '../../armed-button.ts';
import { button, el } from '../../dom.ts';
import { latestAnswer } from '../../latest-answer.ts';
import type { RunsContext } from './context.ts';

/** Check the open run only, never every row in the list or every streamed message. */
export function createFolderNotice(
  context: RunsContext,
  changed: (run: AgentRun) => void,
  focusReply: () => void,
) {
  const checks = latestAnswer();
  const actions = latestAnswer();
  let shown: AgentRun | undefined;
  let busy = false;
  const { element, find, remove, hint } = noticeControls(act);
  function update() {
    const active =
      shown && (isRunLive(shown.status) || shown.status === 'queued');
    hint.textContent = active ? 'Stop the run first.' : '';
    find.disabled = remove.disabled = busy || !context.connected || !!active;
  }

  function missing() {
    checks.drop();
    element.hidden = false;
    update();
  }

  function check(id: string) {
    if (!context.connected) return;
    const mine = checks.ask();
    void context.api
      .call('runs.folderMissing', { id })
      .then((gone) => {
        if (!mine.stale()) element.hidden = !gone;
      })
      .catch((error: unknown) => {
        if (!mine.stale()) context.onError(error);
      });
  }

  async function act(action: 'find' | 'remove') {
    if (!shown || busy) return;
    const { id, folder: previous } = shown;
    const mine = actions.ask();
    const target = action === 'find' ? find : remove;
    busy = true;
    update();
    target.textContent = action === 'find' ? 'Finding…' : 'Removing…';
    try {
      if (action === 'remove') {
        await context.api.call('runs.removeMissing', { id, previous });
        return;
      }
      const [folder] = await context.api.pickFolders('run');
      if (!folder || mine.stale() || !context.connected) return;
      const run = await context.api.call('runs.findFolder', {
        id,
        previous,
        folder,
      });
      if (mine.stale()) return;
      checks.drop();
      element.hidden = true;
      changed(run);
      focusReply();
    } catch (error) {
      if (!mine.stale()) {
        context.onError(error);
        check(id);
      }
    } finally {
      if (!mine.stale()) {
        busy = false;
        target.textContent = action === 'find' ? 'Find folder' : 'Remove run';
        update();
        if (!element.hidden) target.focus();
      }
    }
  }

  function reset() {
    actions.drop();
    checks.drop();
    shown = undefined;
    busy = false;
    find.textContent = 'Find folder';
    remove.blur();
    remove.textContent = 'Remove run';
    element.hidden = true;
  }

  return {
    element,
    missing,
    reset,
    render(run: AgentRun) {
      const fresh = shown?.id !== run.id || shown.folder !== run.folder;
      shown = run;
      update();
      if (fresh) {
        element.hidden = true;
        check(run.id);
      }
    },
    setConnected() {
      update();
      checks.drop();
      if (shown) check(shown.id);
    },
  };
}

function noticeControls(act: (action: 'find' | 'remove') => Promise<void>) {
  const find = button('Find folder', () => void act('find'), {
    className: 'small',
  });
  const remove = el('button', {
    type: 'button',
    className: 'small danger',
    textContent: 'Remove run',
    title:
      'Removes the run with its messages and review comments. Files on disk stay.',
  });
  armOnce(remove, {
    armedText: 'Confirm removal',
    onConfirm: () => void act('remove'),
  });
  const hint = el('span');
  const element = el(
    'div',
    { className: 'run-missing-folder', hidden: true },
    el('strong', { textContent: MISSING_RUN_FOLDER }),
    find,
    remove,
    hint,
  );
  element.setAttribute('role', 'status');

  return { element, find, remove, hint };
}
