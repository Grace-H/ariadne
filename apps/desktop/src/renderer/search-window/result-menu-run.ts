import type { Asked } from '../latest-answer.ts';
import type { ResultAction } from './result-actions.ts';

/** What running an action needs of the window. */
interface RunOptions {
  /** An action that opens something is about to run: close the window. */
  leave(): void;
  /** An action that stays in the window ran: search again. */
  refresh(): void;
  onError(error: unknown): void;
}

/**
 * Runs `action` once the menu has closed. One that opens something closes
 * the window first; any other leaves it open and searches again when done,
 * unless another action or a closed window overtook it (`runs`).
 */
export function runAction(
  action: ResultAction,
  runs: { ask(): Asked },
  options: RunOptions,
): void {
  const { run } = action;
  if (!run) return;
  if (action.leaves) options.leave();
  const mine = runs.ask();
  const done = () => {
    if (!mine.stale() && !action.leaves) options.refresh();
  };
  Promise.resolve()
    .then(run)
    .then(done, (error: unknown) => {
      options.onError(error);
      done();
    });
}
