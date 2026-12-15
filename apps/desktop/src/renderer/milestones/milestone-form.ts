import type { Milestone } from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { addDays } from '../tasks/task-calendar.ts';
import {
  createMilestoneFields,
  type MilestoneValues,
} from './milestone-fields.ts';

export interface MilestoneForm {
  readonly element: HTMLFormElement;
  /** Shows the form empty for a new milestone, or filled with `milestone`. */
  open(milestone?: Milestone): void;
  /** Hides it, after a save or Cancel. */
  close(): void;
  readonly isOpen: boolean;
}

export interface MilestoneFormOptions {
  today(): string;
  /** Stores the values: a new milestone, or changes `editing`. Rejects to say why not. */
  save(values: MilestoneValues, editing: Milestone | undefined): Promise<void>;
  /** Called when the form closes, so the section can hand focus back. */
  closed(): void;
  /** Deletes the milestone being changed. */
  remove(milestone: Milestone): void;
}

/**
 * The inline form that adds a milestone or changes one: name, target day
 * and a short description. A new one is due in two weeks until the user
 * picks another day. Enter in the name saves; Escape cancels.
 */
export function createMilestoneForm({
  today,
  save,
  closed,
  remove,
}: MilestoneFormOptions): MilestoneForm {
  const fields = createMilestoneFields(today);
  const submit = el('button', { type: 'submit', className: 'primary small' });
  const del = button(
    'Delete',
    () => {
      if (editing) remove(editing);
    },
    { className: 'quiet small danger' },
  );
  const element = el(
    'form',
    { className: 'milestone-form', hidden: true },
    fields.element,
    fields.problem,
    el(
      'div',
      { className: 'milestone-form-actions' },
      submit,
      button('Cancel', () => close(), { className: 'quiet small' }),
      del,
    ),
  );
  let editing: Milestone | undefined;
  let saving = false;

  function close(): void {
    if (element.hidden) return;
    element.hidden = true;
    editing = undefined;
    closed();
  }

  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  element.addEventListener('submit', (event) => {
    event.preventDefault();
    const values = saving ? undefined : fields.read();
    if (!values) return;
    const target = editing;
    saving = true;
    submit.disabled = true;
    save(values, target)
      .then(
        () => {
          // Unless the user moved on to another milestone meanwhile.
          if (editing === target) close();
        },
        (error: unknown) => {
          fields.problem.textContent =
            error instanceof Error ? error.message : 'Could not save it.';
        },
      )
      .finally(() => {
        saving = false;
        submit.disabled = false;
      });
  });

  return {
    element,
    open(milestone) {
      editing = milestone;
      submit.textContent = milestone ? 'Save milestone' : 'Add milestone';
      del.hidden = !milestone;
      fields.set(milestone, addDays(today(), 14));
      element.hidden = false;
      fields.focus();
    },
    close,
    get isOpen() {
      return !element.hidden;
    },
  };
}
