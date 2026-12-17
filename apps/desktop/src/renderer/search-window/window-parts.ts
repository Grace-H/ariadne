import type { Shell } from '../shell.ts';
import { $, isMac } from '../shell.ts';
import { el } from '../dom.ts';
import { icon } from '../icons.ts';
import { joinCall } from '../calendars/event-details.ts';
import type { PaletteHit } from '../palette-hits.ts';
import type { SecondAction } from '../palette.ts';
import type { FilterBar, FilteredQuery } from '../search-filters/filter-bar.ts';
import { createFilterMenu } from './filter-menu.ts';
import { createHintBar, type Hint } from './hint-bar.ts';
import { createKindTabs, type KindTabs } from './kind-tabs.ts';
import type { KindTab } from './kinds.ts';
import { windowKey } from './window-keys.ts';
import { loadPreview } from './preview-load.ts';
import { createPreviewPane } from './preview-pane.ts';
import { createScopeChip } from './scope-chip.ts';
import { createSortMenu } from './sort-menu.ts';

/**
 * The search window's parts around the box (#1695): the project as a chip
 * in the box, the kind tabs and the filter row under it (the Filter menu,
 * the chips in use and the Sort menu, #1696), the preview beside the
 * results (#1698), the hint bar at the foot.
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
  const root = $('#palette');
  const filterMenu = createFilterMenu({
    input,
    host: root,
    bar: filters,
    projects: () => shell.projects.filter((project) => !project.archivedAt),
  });
  const sortMenu = createSortMenu({
    input,
    host: root,
    pick: (sort) => {
      filters.sort = sort;
      input.dispatchEvent(new Event('input'));
    },
  });
  const mod = isMac() ? '⌘' : 'Ctrl';
  const preview = createPreviewPane({
    root,
    keys: mod,
    load: (hit) => loadPreview(shell.api, hit),
    onError: shell.showError,
  });
  const toolbar = el(
    'div',
    { className: 'palette-toolbar' },
    filterMenu.button,
    filters.element,
    sortMenu.button,
    preview.button,
  );
  const esc = el('kbd', { className: 'palette-esc', textContent: 'Esc' });
  esc.setAttribute('aria-hidden', 'true');
  const box = el('div', { className: 'palette-box' });
  input.replaceWith(box);
  box.append(icon('search'), scope.chip, input, scope.widen, esc);
  box.after(kinds.element, toolbar);
  const results = $('#palette-results');
  const body = el('div', { className: 'palette-body' });
  results.replaceWith(body);
  body.append(results, preview.element);
  body.after(hints.element);
  const tabs: KindTabs = {
    element: kinds.element,
    render(state) {
      kinds.render(state);
      // Commands have no kinds to filter or sort.
      toolbar.hidden = state.hidden;
      sortMenu.render(filters.sort);
      const { project } = filters.chosen;
      scope.render(project && { id: project.id, name: project.name });
    },
  };
  /**
   * What the window adds to the box's keys: Ctrl+F opens the Filter menu,
   * Alt+S the Sort menu, Ctrl+I the preview, whose text PgUp and PgDn scroll.
   */
  const tools = {
    key: (event: KeyboardEvent) =>
      windowKey(event, {
        tools: !toolbar.hidden,
        filter: filterMenu.open,
        sort: () => sortMenu.button.click(),
        preview,
      }),
    highlight: (hit: PaletteHit | undefined, query: FilteredQuery) =>
      preview.show(hit, query),
    hints: (): Hint[] =>
      toolbar.hidden
        ? []
        : [
            { keys: `${mod} F`, label: 'Filter', run: filterMenu.open },
            {
              keys: 'Alt S',
              label: 'Sort',
              run: () => sortMenu.button.click(),
            },
            ...(preview.available
              ? [{ keys: `${mod} I`, label: 'Preview', run: preview.toggle }]
              : []),
          ],
    edit: filterMenu.edit,
    close: () => {
      filterMenu.close();
      preview.close();
    },
  };
  return { tabs, hints, tools };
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
