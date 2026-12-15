import { isOverdue, type Milestone } from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { milestoneTiming, type MilestoneTally } from './milestone-text.ts';

/** What a milestone's row can do. */
export interface MilestoneRowActions {
  complete(milestone: Milestone): void;
  edit(milestone: Milestone): void;
}

/** A bar of how much of `tally` is done, named for screen readers. */
function bar(tally: MilestoneTally, name: string): HTMLProgressElement {
  const element = el('progress', {
    className: 'task-progress-bar',
    max: Math.max(tally.total, 1),
    value: tally.done,
  });
  element.setAttribute(
    'aria-label',
    `${name}: ${tally.done} of ${tally.total} done`,
  );
  return element;
}

/** A quiet button of the row, kept by `focusKey` across redraws. */
function rowButton(
  text: string,
  label: string,
  focusKey: string,
  onClick: () => void,
): HTMLButtonElement {
  const b = button(text, onClick, { className: 'quiet small' });
  b.setAttribute('aria-label', label);
  b.dataset.focusKey = focusKey;
  return b;
}

/**
 * One milestone: its name, when it is due (in red once it is overdue), its
 * description, a bar and a count of tasks done, and Complete (or Reopen)
 * and Edit.
 */
export function milestoneRow(
  milestone: Milestone,
  tally: MilestoneTally | undefined,
  today: string,
  actions: MilestoneRowActions,
): HTMLLIElement {
  const done = milestone.completedAt !== null;
  const have = tally ?? { done: 0, total: 0 };
  const text = el(
    'span',
    { className: 'home-milestone-text' },
    el('span', {
      className: 'home-milestone-name',
      textContent: milestone.name,
    }),
    el('span', {
      className: isOverdue(milestone, today) ? 'home-due overdue' : 'home-due',
      textContent: milestoneTiming(milestone, today),
    }),
  );
  if (milestone.description) {
    text.append(
      el('span', {
        className: 'home-milestone-description',
        textContent: milestone.description,
      }),
    );
  }
  const verb = done ? 'Reopen' : 'Complete';
  const item = el(
    'li',
    { className: 'home-milestone' },
    text,
    bar(have, milestone.name),
    el('span', {
      className: 'home-progress-count',
      textContent: `${have.done}/${have.total}`,
    }),
    rowButton(
      verb,
      `${verb} ${milestone.name}`,
      `milestone:${milestone.id}`,
      () => actions.complete(milestone),
    ),
    rowButton(
      'Edit',
      `Edit ${milestone.name}`,
      `milestone-edit:${milestone.id}`,
      () => actions.edit(milestone),
    ),
  );
  if (done) item.dataset.completed = 'true';
  return item;
}
