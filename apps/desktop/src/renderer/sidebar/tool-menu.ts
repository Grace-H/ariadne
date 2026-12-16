/**
 * The menu behind ⋯ (#1217): opens under the bar, takes the arrow keys, and
 * closes on Escape, Tab, a press outside or a view chosen in it.
 */
import { menuStops, type ToolBarDom } from './tool-bar-dom.ts';

/** How long a drag rests on ⋯ before the menu opens under it. */
const SPRING_MS = 450;

export interface ToolMenu {
  readonly isOpen: boolean;
  /** Opens it; with `focus` the keyboard goes to its first or last view. */
  open(focus?: 'first' | 'last'): void;
  /** Closes it; `returnFocus` puts the keyboard back on ⋯. */
  close(returnFocus: boolean): void;
  toggle(): void;
  /** A drag rests on ⋯: open the menu if it stays. */
  spring(): void;
  /** The drag left ⋯ or ended. */
  cancelSpring(): void;
}

export function createToolMenu(dom: ToolBarDom): ToolMenu {
  const { more, moreButton } = dom;
  let springTimer: ReturnType<typeof setTimeout> | undefined;
  const isOpen = () => !more.hidden;

  /** A press outside the menu and ⋯ closes it, as menus do. */
  function pressOutside(event: PointerEvent): void {
    const target = event.target as Node;
    if (!more.contains(target) && !moreButton.contains(target)) close(false);
  }

  function open(focus?: 'first' | 'last'): void {
    if (isOpen() || moreButton.hidden) return;
    more.hidden = false;
    moreButton.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', pressOutside);
    const items = menuStops(dom);
    if (focus) (focus === 'last' ? items.at(-1) : items[0])?.focus();
  }

  function close(returnFocus: boolean): void {
    clearTimeout(springTimer);
    if (!isOpen()) return;
    more.hidden = true;
    moreButton.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', pressOutside);
    if (returnFocus) moreButton.focus();
  }

  // Choosing a view behind ⋯ closes the menu; the view's own click ran first.
  more.addEventListener('click', (event) => {
    if ((event.target as Element).closest('button')) close(false);
  });

  more.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const items = menuStops(dom);
    const at = items.indexOf(event.target as HTMLButtonElement);
    const step = (to: number) => items[(to + items.length) % items.length];
    const target =
      event.key === 'ArrowDown'
        ? step(at + 1)
        : event.key === 'ArrowUp'
          ? step(at - 1)
          : event.key === 'Home'
            ? items[0]
            : event.key === 'End'
              ? items.at(-1)
              : undefined;
    if (target) {
      event.preventDefault();
      target.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Tab') close(false);
  });

  return {
    get isOpen() {
      return isOpen();
    },
    open,
    close,
    toggle: () => (isOpen() ? close(true) : open('first')),
    spring() {
      clearTimeout(springTimer);
      springTimer = setTimeout(() => open(), SPRING_MS);
    },
    cancelSpring: () => clearTimeout(springTimer),
  };
}
