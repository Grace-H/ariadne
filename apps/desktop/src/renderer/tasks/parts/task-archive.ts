import type { TasksContext } from '../tasks-context.ts';
import { button } from '../../dom.ts';

export function restoreTaskButton(
  context: TasksContext,
  title: HTMLElement,
): HTMLButtonElement {
  const restore = button(
    'Restore archived task',
    () => {
      const id = context.openId;
      if (!id) return;
      title.focus();
      context.run(
        context.api
          .call('tasks.unarchive', { id })
          .then(() => context.refresh()),
      );
    },
    { className: 'small' },
  );
  return restore;
}
