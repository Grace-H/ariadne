import { button, el } from '../dom.ts';

/** The pieces of the Milestones section that the section fills in. */
export interface MilestonesParts {
  heading: HTMLElement;
  count: HTMLElement;
  addButton: HTMLButtonElement;
  status: HTMLElement;
  retry: HTMLButtonElement;
  list: HTMLUListElement;
  announce: HTMLElement;
}

/** Makes the heading, buttons, status lines and list, still empty. */
export function milestonesParts(on: {
  add(): void;
  reload(): void;
}): MilestonesParts {
  const heading = el('h2', { textContent: 'Milestones', tabIndex: -1 });
  heading.dataset.focusKey = 'milestones';
  const addButton = button('Add milestone', on.add, {
    className: 'quiet small',
  });
  addButton.dataset.focusKey = 'milestone-add';
  const retry = button('Try again', on.reload, { className: 'quiet small' });
  retry.hidden = true;
  const list = el('ul', {
    className: 'home-progress-list home-milestones-list',
  });
  list.setAttribute('aria-label', 'Milestones');
  const announce = el('p', { className: 'visually-hidden' });
  announce.setAttribute('role', 'status');
  return {
    heading,
    count: el('span', { className: 'home-count' }),
    addButton,
    status: el('p', { className: 'hint' }),
    retry,
    list,
    announce,
  };
}

/** The section: a head with the count and Add, the form, then the list. */
export function milestonesElement(
  parts: MilestonesParts,
  form: HTMLElement,
): HTMLElement {
  return el(
    'section',
    { className: 'home-section home-milestones' },
    el(
      'div',
      { className: 'home-milestones-head' },
      parts.heading,
      parts.count,
      parts.addButton,
    ),
    form,
    parts.status,
    parts.retry,
    parts.list,
    parts.announce,
  );
}

/** What the status lines say: loading, failed, or nothing yet. */
export function drawStatus(
  parts: Pick<MilestonesParts, 'count' | 'addButton' | 'status' | 'retry'>,
  now: {
    projectId: string | undefined;
    state: 'loading' | 'loaded' | 'failed';
    shown: number;
    any: boolean;
  },
): void {
  const { state, shown } = now;
  parts.count.textContent =
    now.projectId !== undefined && state === 'loaded' ? String(shown) : '';
  parts.addButton.disabled = now.projectId === undefined;
  parts.retry.hidden = state !== 'failed' || now.any;
  let line: string | undefined;
  if (state === 'loading') line = 'Loading…';
  else if (shown === 0)
    line =
      state === 'failed'
        ? 'Could not load the milestones.'
        : 'No milestones yet. Add one to plan what has to be done by when.';
  parts.status.hidden = line === undefined;
  parts.status.textContent = line ?? '';
}
