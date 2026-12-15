import { MAX_MILESTONE_DESCRIPTION, MilestoneName } from '@ariadne/contracts';
import { createDatePicker } from '../date-picker/date-picker.ts';
import { el } from '../dom.ts';

/** The words and day a form holds, as a milestone takes them. */
export interface MilestoneValues {
  name: string;
  targetDate: string;
  description: string;
}

/** The fields of the milestone form, and ways to fill and read them. */
export interface MilestoneFields {
  /** The fields with their labels, to put in the form. */
  readonly element: HTMLFieldSetElement;
  /** The line that says why the form can't be saved. */
  readonly problem: HTMLElement;
  set(values: MilestoneValues | undefined, today: string): void;
  /** The values to store, or says what is missing and returns undefined. */
  read(): MilestoneValues | undefined;
  focus(): void;
}

/** A labelled field in the form. */
function labelled(text: string, input: HTMLElement): HTMLLabelElement {
  return el('label', {}, el('span', { textContent: text }), input);
}

/** Name, target day and description, with what the form says when one is wrong. */
export function createMilestoneFields(today: () => string): MilestoneFields {
  const legend = el('legend');
  const name = el('input', { className: 'field', maxLength: 80 });
  name.required = true;
  const day = createDatePicker({
    className: 'field milestone-day',
    label: 'Target date',
    clearable: false,
    placeholder: 'Pick a day',
    today,
  });
  const description = el('textarea', {
    className: 'field',
    rows: 2,
    maxLength: MAX_MILESTONE_DESCRIPTION,
  });
  description.placeholder = 'What does reaching it mean?';
  description.setAttribute('aria-label', 'Milestone description');
  const problem = el('p', {
    className: 'milestone-problem',
    id: 'milestone-problem',
  });
  problem.setAttribute('role', 'alert');
  for (const field of [name, day])
    field.setAttribute('aria-describedby', problem.id);

  const fail = (why: string, field: HTMLElement): undefined => {
    problem.textContent = why;
    field.focus();
    return undefined;
  };
  return {
    element: el(
      'fieldset',
      {},
      legend,
      labelled('Name', name),
      labelled('Target date', day),
      labelled('Description', description),
    ),
    problem,
    set(values, today) {
      legend.textContent = values ? `Change ${values.name}` : 'New milestone';
      name.value = values?.name ?? '';
      day.value = values?.targetDate ?? today;
      description.value = values?.description ?? '';
      name.removeAttribute('aria-invalid');
      problem.textContent = '';
    },
    read() {
      name.removeAttribute('aria-invalid');
      const parsed = MilestoneName.safeParse(name.value);
      if (!parsed.success) {
        name.setAttribute('aria-invalid', 'true');
        return fail(parsed.error.issues[0]?.message ?? 'Name it.', name);
      }
      if (!day.value) return fail('Pick the day it is due.', day);
      problem.textContent = '';
      return {
        name: parsed.data,
        targetDate: day.value,
        description: description.value.trim(),
      };
    },
    focus: () => name.focus(),
  };
}
