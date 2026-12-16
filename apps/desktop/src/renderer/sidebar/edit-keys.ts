/**
 * How Edit sidebar is reached and left (#1220): a right-click on the
 * sidebar's empty places offers it, Esc leaves it and Ctrl+Z undoes the
 * last change.
 */
import type { Project } from '@ariadne/contracts';
import { el } from '../dom.ts';
import { createMenu, placeMenu, type MenuChoice } from '../menu-button.ts';
import { overlayOpen } from '../modal.ts';
import { $, type Shell } from '../shell.ts';

export interface EditKeysOptions {
  shell: Pick<Shell, 'connected'>;
  panel: HTMLElement;
  current(): Project | undefined;
  editing(): boolean;
  start(): void;
  stop(): void;
  undo(): void;
}

export function wireEditKeys({
  shell,
  panel,
  current,
  editing,
  start,
  stop,
  undo,
}: EditKeysOptions): void {
  const sidebar = $('#sidebar');
  const contextEl = el('div', {
    className: 'menu',
    id: 'sidebar-context-menu',
  });
  contextEl.setAttribute('aria-label', 'Sidebar');
  document.body.append(contextEl);
  const context = createMenu<MenuChoice>({
    menu: contextEl,
    choices: () => [{ label: 'Edit sidebar' }],
    choose: () => start(),
    opener: () => undefined,
  });
  sidebar.addEventListener('contextmenu', (event) => {
    const target = event.target;
    if (event.defaultPrevented || editing() || !(target instanceof Element))
      return;
    if (!shell.connected || !current()) return;
    // Fields and text keep their own menus.
    if (target.closest('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    context.open();
    placeMenu(contextEl, sidebar, event.detail === 0 ? undefined : event);
  });

  document.addEventListener('keydown', (event) => {
    if (!editing()) return;
    const active = document.activeElement;
    // Keys count while the keyboard is in the panel or nowhere in particular.
    const inside = active === document.body || panel.contains(active);
    if (event.key === 'Escape' && inside && !overlayOpen()) {
      event.preventDefault();
      stop();
    } else if (
      event.key.toLowerCase() === 'z' &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      inside
    ) {
      event.preventDefault();
      undo();
    }
  });
}
