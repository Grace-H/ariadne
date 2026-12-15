import type { Milestone } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import type { ShowNotice } from '../notice.ts';
import type { MilestoneValues } from './milestone-fields.ts';

/** What the actions need of the section they change. */
export interface MilestoneActionsContext {
  api: Pick<AriadneBridge, 'call'>;
  showNotice: ShowNotice;
  onError(error: unknown): void;
  /** The project shown. */
  projectId(): string | undefined;
  /** Puts a milestone, as the host has it now, in the list. */
  put(milestone: Milestone): void;
  /** Takes a milestone out of the list. */
  forget(id: string): void;
  /** Ignores the list answers still on their way, after a write. */
  drop(): void;
  /** Loads the list again. */
  reload(): Promise<void>;
  /** Says what happened to screen readers. */
  tell(text: string): void;
  /** Closes the form and lands the keyboard where it can go on. */
  afterRemove(): void;
}

export interface MilestoneActions {
  create(values: MilestoneValues): Promise<void>;
  change(before: Milestone, values: MilestoneValues): Promise<void>;
  complete(milestone: Milestone): Promise<void>;
  remove(milestone: Milestone): Promise<void>;
}

/**
 * What the Milestones section does to the host: add, change, complete and
 * delete a milestone, each told in a notice whose Undo takes it back.
 */
export function createMilestoneActions(
  context: MilestoneActionsContext,
): MilestoneActions {
  const { api, drop, onError, tell } = context;
  /** Keeps a late answer out of another project's list. */
  const put = (milestone: Milestone) => {
    if (milestone.projectId === context.projectId()) context.put(milestone);
  };

  /** Tells what happened, with an Undo that works for as long as it shows. */
  function undoable(text: string, undo: () => Promise<unknown>): void {
    tell(text);
    let used = false;
    context.showNotice(text, {
      label: 'Undo',
      name: `Undo: ${text}`,
      run: () => {
        if (used) return;
        used = true;
        drop();
        undo().then(() => {
          tell(`Undid: ${text}`);
          return context.reload();
        }, onError);
      },
    });
  }

  return {
    async create(values) {
      const projectId = context.projectId();
      if (projectId === undefined) return;
      const made = await api.call('milestones.create', {
        projectId,
        ...values,
      });
      drop();
      put(made);
      undoable(`${made.name} added.`, () =>
        api.call('milestones.delete', { id: made.id }),
      );
    },
    async change(before, values) {
      const after = await api.call('milestones.update', {
        id: before.id,
        ...values,
      });
      drop();
      put(after);
      undoable(`${after.name} saved.`, () =>
        api.call('milestones.update', {
          id: before.id,
          name: before.name,
          targetDate: before.targetDate,
          description: before.description,
        }),
      );
    },
    async complete(milestone) {
      const done = milestone.completedAt === null;
      try {
        const after = await api.call('milestones.update', {
          id: milestone.id,
          completed: done,
        });
        drop();
        put(after);
        undoable(
          done ? `${after.name} completed.` : `${after.name} opened again.`,
          () =>
            api.call('milestones.update', {
              id: milestone.id,
              completed: !done,
            }),
        );
      } catch (error) {
        onError(error);
      }
    },
    async remove(milestone) {
      try {
        const gone = await api.call('milestones.delete', { id: milestone.id });
        drop();
        context.forget(milestone.id);
        context.afterRemove();
        undoable(`${milestone.name} deleted.`, () =>
          api.call('milestones.restore', {
            milestone: gone.milestone,
            taskIds: gone.taskIds,
          }),
        );
      } catch (error) {
        onError(error);
      }
    },
  };
}
