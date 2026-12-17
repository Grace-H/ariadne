import type { Shell } from '../shell.ts';
import { $ } from '../shell.ts';
import { el } from '../dom.ts';
import { icon } from '../icons.ts';
import { joinCall } from '../calendars/event-details.ts';
import type { PaletteHit } from '../palette-hits.ts';
import type { SecondAction } from '../palette.ts';
import type { FilterBar } from '../search-filters/filter-bar.ts';
import { createHintBar } from './hint-bar.ts';
import { createKindTabs, type KindTabs } from './kind-tabs.ts';
import type { KindTab } from './kinds.ts';
import { createScopeChip } from './scope-chip.ts';

/**
 * The search window's parts around the box (#1695): the project as a chip
 * in the box, the kind tabs and filter chips under it, the hint bar at
 * the foot.
 */
export function windowParts(
  shell: Shell,
  input: HTMLInputElement,
  filters: FilterBar,
  pickTab: (tab: KindTab) => void,
) {
  const scope = createScopeChip({
    input,
    projects: () => shell.projects.filter((project) => !project.archivedAt),
    pick: (project) => {
      filters.narrow('project', project ? { project } : {});
      input.dispatchEvent(new Event('input'));
    },
  });
  const kinds = createKindTabs({ input, pick: pickTab });
  const hints = createHintBar();
  const esc = el('kbd', { className: 'palette-esc', textContent: 'Esc' });
  esc.setAttribute('aria-hidden', 'true');
  const box = el('div', { className: 'palette-box' });
  input.replaceWith(box);
  box.append(icon('search'), scope.chip, input, scope.widen, esc);
  box.after(kinds.element, filters.element);
  $('#palette-results').after(hints.element);
  const tabs: KindTabs = {
    element: kinds.element,
    render(state) {
      kinds.render(state);
      const { project } = filters.chosen;
      scope.render(project && { id: project.id, name: project.name });
    },
  };
  return { tabs, hints };
}

/** Pages found with the day each last changed, which the host leaves out. */
export function withPageDates(shell: Shell, hits: PaletteHit[]): PaletteHit[] {
  return hits.map((hit) => {
    const page = hit.kind === 'page' && shell.pagesById.get(hit.id);
    return page ? { ...hit, date: page.updatedAt } : hit;
  });
}

/** A row's second action (Ctrl+Enter): a page in a new window, a call joined. */
export function secondAction(
  shell: Shell,
  hit: PaletteHit,
): SecondAction | undefined {
  if (hit.kind === 'page')
    return {
      label: 'New window',
      run: () => {
        // The other window loads the page from the host: send edits first.
        void shell
          .saveAll()
          .then(() => shell.api.openPageWindow(hit.id))
          .catch(shell.showError);
      },
    };
  const event = hit.event;
  if (event?.callUrl)
    return {
      label: 'Join call',
      run: () => joinCall(shell.api, event, shell.showError),
    };
  return undefined;
}
