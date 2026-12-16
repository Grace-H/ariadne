import type { Peek } from './peek.ts';

/**
 * Wires the sidebar's events to the peek (#1224): the pointer over a row,
 * Alt, Space on a focused row and Esc. `signal` ends the listeners; a window
 * keeps them for its whole life, a test ends them.
 */
export function listenForPeek(
  tree: HTMLElement,
  peek: Peek,
  signal?: AbortSignal,
): void {
  const idOf = (target: EventTarget | null): string | undefined =>
    (target as Element).closest<HTMLElement>('[role="treeitem"]')?.dataset.id;
  const on: AddEventListenerOptions = signal ? { signal } : {};
  tree.addEventListener(
    'pointerover',
    (event) => peek.hover(idOf(event.target)),
    on,
  );
  tree.addEventListener('pointerleave', () => peek.hover(undefined), on);
  tree.addEventListener('pointerdown', peek.close, on);
  tree.addEventListener(
    'focusin',
    (event) => peek.focusMoved(idOf(event.target)),
    on,
  );
  tree.addEventListener(
    'keydown',
    (event) => {
      const row = event.target as HTMLElement;
      if (event.key !== ' ' || row.getAttribute('role') !== 'treeitem') return;
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey)
        return;
      if (event.shiftKey || !row.dataset.id) return;
      event.preventDefault();
      peek.toggle(row.dataset.id);
    },
    on,
  );
  tree.addEventListener('tree-drawn', peek.treeDrawn, on);
  const capture: AddEventListenerOptions = { ...on, capture: true };
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Alt' && !event.repeat) peek.alt(true);
      else if (event.key === 'Escape' && peek.escape()) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    capture,
  );
  document.addEventListener(
    'keyup',
    (event) => {
      if (event.key === 'Alt') peek.alt(false);
    },
    capture,
  );
  window.addEventListener('blur', peek.blurred, on);
  // The card sits where a row was: scrolling or resizing moves the row away.
  document.addEventListener('scroll', peek.close, capture);
  window.addEventListener('resize', peek.close, on);
}
