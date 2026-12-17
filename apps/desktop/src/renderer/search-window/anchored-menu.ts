import { createMenu, type MenuChoice } from '../menu-button.ts';
import { placeMenu } from '../picker/place.ts';

export interface AnchoredMenu {
  readonly isOpen: boolean;
  /** Opens the menu under `anchor`, the first choice having the keys. */
  open(anchor: HTMLElement): void;
  close(returnFocus: boolean): void;
}

/**
 * A menu that opens under whichever element asks (a chip, the Filter
 * button), over the window as the app's dropdowns are, and closes when the
 * window is resized. The menu is `menu`'s own element: place it inside the
 * search window, so a press in it never counts as leaving the window.
 */
export function createAnchoredMenu<C extends MenuChoice>(options: {
  menu: HTMLElement;
  label: string;
  choices(): C[];
  choose(choice: C): void;
}): AnchoredMenu {
  const { menu: element } = options;
  element.classList.add('menu', 'menu-floating');
  element.popover = 'manual';
  element.setAttribute('aria-label', options.label);
  let anchor: HTMLElement | undefined;
  let shown = false;
  const resized = () => menu.close(false);
  const menu = createMenu<C>({
    menu: element,
    choices: options.choices,
    choose: options.choose,
    opener: () => anchor,
    closed: () => {
      window.removeEventListener('resize', resized);
      if (shown) element.hidePopover();
      shown = false;
    },
  });

  function place(): void {
    if (!anchor) return;
    element.style.removeProperty('--menu-room');
    const { left, top, maxHeight } = placeMenu(
      anchor.getBoundingClientRect(),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: innerWidth, height: innerHeight },
    );
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    element.style.setProperty('--menu-room', `${maxHeight}px`);
  }

  return {
    get isOpen() {
      return menu.isOpen;
    },
    open(from) {
      anchor = from;
      // Before the menu opens, so its first item can take the keys.
      if (!shown) element.showPopover();
      shown = true;
      window.addEventListener('resize', resized);
      menu.open('first');
      place();
    },
    close: (returnFocus) => menu.close(returnFocus),
  };
}
