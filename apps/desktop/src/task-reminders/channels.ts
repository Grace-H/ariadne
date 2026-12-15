import { listen, type RendererIpc } from '../bridge-ipc.ts';

/** Main asks a window to open a task, after a click on its reminder. */
export const OPEN_TASK_CHANNEL = 'ariadne:open-task';

/** Task reminders, which main shows as desktop notifications. */
export interface TaskRemindersApi {
  onOpenRemindedPage(listener: (id: string) => void): () => void;
  /** The user clicked a task's reminder: show that task. */
  onOpenTask(listener: (taskId: string) => void): () => void;
}

export function taskRemindersApi(ipc: RendererIpc): TaskRemindersApi {
  return {
    onOpenRemindedPage: (listener) => listen(ipc, OPEN_REMINDED_PAGE, listener),
    onOpenTask: (listener) => listen(ipc, OPEN_TASK_CHANNEL, listener),
  };
}

export const OPEN_REMINDED_PAGE = 'ariadne:open-reminded-page';
