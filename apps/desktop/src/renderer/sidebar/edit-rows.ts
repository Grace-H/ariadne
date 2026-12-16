/**
 * The rows of Edit sidebar (#1220): a part each, with a grip to drag it by
 * (Alt and the arrow keys from the keyboard), a switch and a remove button.
 */
import {
  sidebarParts,
  type Page,
  type Project,
  type SavedView,
  type SidebarChange,
  type SidebarPart,
} from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { icon } from '../icons.ts';
import type { EditChanges } from './edit-changes.ts';
import { createPartDrag } from './edit-drag.ts';
import { PART_ICONS, partDetail, partLabel } from './part-edit.ts';
import { askSearchEdit } from './search-edit.ts';

export interface PartRowsOptions {
  /** The element the rows go in. */
  list: HTMLElement;
  /** The project's pages and saved views, for what a pinned part points at. */
  pages(project: Project): ReadonlyMap<string, Page>;
  views(): readonly SavedView[];
  change(project: Project, request: SidebarChange, focusKey?: string): boolean;
  /** Puts the keyboard on the add button, when no part is left to hold it. */
  focusFallback(): void;
}

export interface PartRows {
  draw(project: Project): void;
  /** Whether a part is being dragged: a redraw then waits. */
  dragging(): boolean;
}

/** A switch button, on when `on`; its name says what it shows. */
function switchButton(
  name: string,
  on: boolean,
  key: string,
  press: () => void,
): HTMLButtonElement {
  const toggle = button('', press);
  toggle.className = 'edit-switch';
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', String(on));
  toggle.setAttribute('aria-label', name);
  toggle.dataset['focusKey'] = key;
  return toggle;
}

/** The filter button of a smart section: asks again what it looks for. */
function editSearchButton(
  project: Project,
  part: Extract<SidebarPart, { type: 'search' }>,
  label: string,
  change: PartRowsOptions['change'],
): HTMLButtonElement[] {
  const edit = button('', () => {
    void askSearchEdit(part, edit).then((request) => {
      if (request) change(project, request, `edit:${part.id}`);
    });
  });
  edit.className = 'edit-remove';
  edit.append(icon('filter'));
  edit.setAttribute('aria-label', `Edit ${label}`);
  edit.title = 'Edit what it looks for';
  edit.dataset['focusKey'] = `edit:${part.id}`;
  return [edit];
}

export function createPartRows(options: PartRowsOptions): PartRows {
  const { list, change } = options;
  const drag = createPartDrag(list, change);

  function gripOf(
    project: Project,
    part: SidebarPart,
    label: string,
    place: [number, number],
  ): HTMLButtonElement {
    const [index, total] = place;
    const grip = button('', () => {});
    grip.className = 'edit-grip';
    grip.append(icon('grip'));
    grip.setAttribute(
      'aria-label',
      `Move ${label}, place ${index + 1} of ${total}. Alt and the arrow keys move it.`,
    );
    grip.dataset['focusKey'] = `grip:${part.id}`;
    grip.addEventListener('keydown', (event) => {
      const up = event.key === 'ArrowUp';
      if (!event.altKey || (!up && event.key !== 'ArrowDown')) return;
      event.preventDefault();
      const to = index + (up ? -1 : 1);
      if (to >= 0 && to < total)
        change(
          project,
          { action: 'move', part: part.id, index: to },
          `grip:${part.id}`,
        );
    });
    return grip;
  }

  /** After a removal the keyboard goes to the part that took its place. */
  function focusAfterRemove(index: number): void {
    queueMicrotask(() => {
      const grips = list.querySelectorAll<HTMLElement>('.edit-grip');
      const next = grips[Math.min(index, grips.length - 1)];
      if (next) next.focus();
      else options.focusFallback();
    });
  }

  function row(
    project: Project,
    part: SidebarPart,
    place: [number, number],
  ): HTMLElement {
    const pages = options.pages(project);
    const label = partLabel(part, pages, options.views());
    const detail = partDetail(part, pages, options.views());
    const toggle = switchButton(
      `Show ${label}`,
      !part.hidden,
      `switch:${part.id}`,
      () =>
        change(
          project,
          { action: part.hidden ? 'show' : 'hide', part: part.id },
          `switch:${part.id}`,
        ),
    );
    const remove = button('', () => {
      change(project, { action: 'remove', part: part.id });
      focusAfterRemove(place[0]);
    });
    remove.className = 'edit-remove';
    remove.append(icon('close'));
    remove.setAttribute('aria-label', `Remove ${label} from the sidebar`);
    remove.title = 'Remove from the sidebar';
    // A smart section's words, kind and time can be changed.
    const editButton =
      part.type === 'search'
        ? editSearchButton(project, part, label, change)
        : [];
    const item = el(
      'div',
      { className: 'edit-part' },
      gripOf(project, part, label, place),
      icon(PART_ICONS[part.type]),
      el('span', { className: 'edit-name', textContent: label }),
      ...(detail && detail !== label
        ? [el('span', { className: 'edit-detail', textContent: detail })]
        : []),
      toggle,
      ...editButton,
      remove,
    );
    item.setAttribute('role', 'listitem');
    item.dataset['part'] = part.id;
    if (part.hidden) item.dataset['hidden'] = 'true';
    drag.attach(project, item, part.id);
    return item;
  }

  return {
    dragging: drag.active,
    draw(project) {
      const all = sidebarParts(project);
      list.replaceChildren(
        ...all.map((part, index) => row(project, part, [index, all.length])),
      );
      if (all.length === 0)
        list.append(
          el('p', {
            className: 'edit-empty',
            textContent:
              'The sidebar has no parts. Add one below, or reset it to start from a kind.',
          }),
        );
    },
  };
}

/** The tool bar's row: its icons drag where they are, and its words switch here. */
export function drawToolBarRow(
  row: HTMLElement,
  project: Project,
  changes: Pick<EditChanges, 'apply'>,
): void {
  const on = project.sidebar?.tiles ?? false;
  const toggle = switchButton('Words under the icons', on, 'tiles', () =>
    changes.apply(
      project,
      { tiles: !on },
      on ? 'Words under the icons are hidden.' : 'Words show under the icons.',
      'tiles',
    ),
  );
  row.title = 'Drag the tool bar’s icons above to move them.';
  row.replaceChildren(
    icon('grid'),
    el(
      'span',
      { className: 'edit-name' },
      'Tool bar',
      el('span', {
        className: 'edit-detail',
        textContent: 'Words under the icons',
      }),
    ),
    toggle,
  );
}
