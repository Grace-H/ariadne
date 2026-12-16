/**
 * The elements of Edit sidebar's panel (#1220): the heading with Done, the
 * tool bar's row, the list of parts and the foot with Add to sidebar, Reset
 * and the link to Settings.
 */
import { button, el } from '../dom.ts';

export interface EditPanel {
  heading: HTMLElement;
  done: HTMLButtonElement;
  tilesRow: HTMLElement;
  list: HTMLElement;
  addButton: HTMLButtonElement;
  addMenu: HTMLElement;
  resetButton: HTMLButtonElement;
  resetMenu: HTMLElement;
  settings: HTMLButtonElement;
  /** Read aloud, not shown. */
  status: HTMLElement;
}

/** Fills `panel` with Edit sidebar's elements; `stop` is Done, `settings` the link. */
export function buildEditPanel(
  panel: HTMLElement,
  actions: { stop(): void; settings(): void },
): EditPanel {
  const status = el('p', { className: 'visually-hidden' });
  status.setAttribute('role', 'status');
  const heading = el('h2', {
    className: 'edit-title',
    textContent: 'Edit sidebar',
  });
  heading.tabIndex = -1;
  heading.id = 'sidebar-edit-title';
  const done = button('Done', actions.stop);
  done.className = 'edit-done';
  const list = el('div', { className: 'edit-parts' });
  list.setAttribute('role', 'list');
  list.setAttribute('aria-label', 'Parts of the sidebar');
  const tilesRow = el('div', { className: 'edit-bar' });
  const addButton = button('Add to sidebar', () => {});
  addButton.className = 'edit-add';
  const addMenu = el('div', { className: 'menu', id: 'sidebar-add-menu' });
  const resetButton = button('Reset…', () => {});
  resetButton.className = 'edit-reset';
  const resetMenu = el('div', { className: 'menu', id: 'sidebar-reset-menu' });
  const settings = button('More in Settings', actions.settings);
  settings.className = 'edit-link';
  panel.setAttribute('aria-labelledby', heading.id);
  panel.setAttribute('role', 'region');
  panel.append(
    el('div', { className: 'edit-head' }, heading, done),
    tilesRow,
    list,
    el(
      'div',
      { className: 'edit-foot' },
      addButton,
      addMenu,
      resetButton,
      resetMenu,
      settings,
    ),
    status,
  );
  return {
    heading,
    done,
    tilesRow,
    list,
    addButton,
    addMenu,
    resetButton,
    resetMenu,
    settings,
    status,
  };
}
