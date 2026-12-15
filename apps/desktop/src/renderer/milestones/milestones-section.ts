import type { HostEvent, Milestone, Task } from '@ariadne/contracts';
import type { AriadneBridge } from '../../ipc.ts';
import { keepingFocus } from '../dom.ts';
import { latestAnswer } from '../latest-answer.ts';
import { holdWhilePressed } from '../press-guard.ts';
import type { ShowNotice } from '../notice.ts';
import { createMilestoneActions } from './milestone-actions.ts';
import { createMilestoneForm } from './milestone-form.ts';
import {
  drawStatus,
  milestonesElement,
  milestonesParts,
} from './milestones-parts.ts';
import { milestoneRow } from './milestone-row.ts';
import { milestoneOrder, milestoneTallies } from './milestone-text.ts';

export interface MilestonesSectionOptions {
  api: Pick<AriadneBridge, 'call' | 'onHostEvent'>;
  /** Every task as last loaded, and whether they have loaded at all. */
  tasks(): readonly Task[];
  tasksReady(): boolean;
  today(): string;
  showNotice: ShowNotice;
  onError(error: unknown): void;
}

export interface MilestonesSection {
  /** The Milestones section, heading included. */
  readonly element: HTMLElement;
  readonly heading: HTMLElement;
  /** Shows the milestones of a project, loading them; undefined stops it. */
  show(projectId: string | undefined): void;
  /** Draws again from the tasks as they are now. */
  render(): void;
  /** Loads again, as after a reconnect. */
  refresh(): Promise<void>;
  /** Opens the form for a new milestone, with the keyboard in it. */
  add(): void;
}

/** How long it waits for a burst of changes to settle before loading. */
export const MILESTONES_SETTLE_MS = 150;

type Load = 'loading' | 'loaded' | 'failed';

/** Whether a host event may have changed a project's milestones. */
function touchesMilestones(event: HostEvent): boolean {
  return event.event === 'tasks.changed' || event.event === 'projects.changed';
}

/**
 * A project's Milestones on its home: the points it works towards in date
 * order, each with its tasks done against all, a bar, and how soon it is
 * due or that it is overdue. Milestones are added, changed, completed and
 * deleted here, each with an Undo, and the list follows changes made in
 * other windows or by agents.
 */
export function createMilestonesSection({
  api,
  tasks,
  tasksReady,
  today,
  showNotice,
  onError,
}: MilestonesSectionOptions): MilestonesSection {
  const { heading, count, addButton, status, retry, list, announce } =
    milestonesParts({ add: () => add(), reload: () => void load() });
  const form = createMilestoneForm({
    today,
    save: (values, editing) =>
      editing ? actions.change(editing, values) : actions.create(values),
    closed: () => (addButton.isConnected ? addButton.focus() : undefined),
    remove: (milestone) => void actions.remove(milestone),
  });
  const element = milestonesElement(
    { heading, count, addButton, status, retry, list, announce },
    form.element,
  );

  /** Only the newest list asked for is shown. */
  const loads = latestAnswer();
  let projectId: string | undefined;
  let milestones: Milestone[] = [];
  let state: Load = 'loading';
  let settle: ReturnType<typeof setTimeout> | undefined;
  const guard = holdWhilePressed(element, () => render());
  const tell = (text: string) => void (announce.textContent = text);

  async function load(): Promise<void> {
    const id = projectId;
    if (id === undefined) return;
    const asked = loads.ask();
    if (milestones.length === 0) state = 'loading';
    render();
    try {
      const listed = await api.call('milestones.list', { projectId: id });
      if (asked.stale()) return;
      milestones = listed;
      state = 'loaded';
    } catch (error) {
      if (asked.stale()) return;
      state = 'failed';
      if (milestones.length > 0) onError(error);
    }
    render();
  }

  const actions = createMilestoneActions({
    api,
    showNotice,
    onError,
    projectId: () => projectId,
    put(milestone) {
      milestones = [
        ...milestones.filter((m) => m.id !== milestone.id),
        milestone,
      ];
      state = 'loaded';
      render();
    },
    forget(id) {
      milestones = milestones.filter((m) => m.id !== id);
    },
    drop: loads.drop,
    reload: load,
    tell,
    afterRemove() {
      form.close();
      render();
      // The row that had the keyboard is gone: land on the next one.
      (
        list.querySelector<HTMLElement>('[data-focus-key]') ?? addButton
      ).focus();
    },
  });

  function add(): void {
    if (projectId === undefined) return;
    form.open();
  }

  function render(): void {
    if (guard.held()) return;
    const own = milestoneOrder(milestones);
    drawStatus(
      { count, addButton, status, retry },
      { projectId, state, shown: own.length, any: milestones.length > 0 },
    );
    const tallies = tasksReady() ? milestoneTallies(tasks()) : undefined;
    const day = today();
    const rowActions = {
      complete: (m: Milestone) => void actions.complete(m),
      edit: (m: Milestone) => form.open(m),
    };
    keepingFocus(element, () =>
      list.replaceChildren(
        ...own.map((m) => milestoneRow(m, tallies?.get(m.id), day, rowActions)),
      ),
    );
  }

  api.onHostEvent((event) => {
    if (projectId === undefined || !touchesMilestones(event)) return;
    clearTimeout(settle);
    settle = setTimeout(() => void load(), MILESTONES_SETTLE_MS);
  });

  return {
    element,
    heading,
    show(id) {
      if (id === projectId) return;
      projectId = id;
      clearTimeout(settle);
      loads.drop();
      form.close();
      milestones = [];
      state = 'loading';
      render();
      if (id !== undefined) void load();
    },
    render,
    refresh: load,
    add,
  };
}
