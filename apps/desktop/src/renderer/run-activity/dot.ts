/**
 * The amber dot (#1223): an agent is working in this row, part or project.
 * Put in place, changed in place and taken away in place, so a change in
 * what agents do never redraws the row under the user.
 */
import type { RunActivity } from '@ariadne/contracts';
import { el } from '../dom.ts';
import { workingWords } from './working.ts';

/** The dot that `host` holds, if it has one. */
function dotOf(host: HTMLElement): HTMLElement | null {
  for (const child of host.children)
    if (child.classList.contains('working-dot')) return child as HTMLElement;
  return null;
}

/**
 * Shows `runs` on `host` as a dot, with the words as its tooltip and name,
 * or takes the dot off when none works. `where` finishes "is working …".
 * The dot goes after `host`'s child with `data-dot-after`, else last.
 */
export function showWorking(
  host: HTMLElement,
  runs: readonly RunActivity[],
  where = 'here',
): void {
  const found = dotOf(host);
  if (runs.length === 0) {
    found?.remove();
    return;
  }
  const words = workingWords(runs, where);
  if (found) {
    if (found.title !== words) {
      found.title = words;
      found.setAttribute('aria-label', words);
    }
    return;
  }
  const dot = el('span', { className: 'working-dot', title: words });
  dot.setAttribute('role', 'img');
  dot.setAttribute('aria-label', words);
  const after = host.querySelector(':scope > [data-dot-after]');
  if (after) after.after(dot);
  else host.append(dot);
}
