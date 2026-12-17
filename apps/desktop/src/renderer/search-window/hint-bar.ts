import { el } from '../dom.ts';

/** A key that works now, and what pressing its button does. */
export interface Hint {
  keys: string;
  label: string;
  run(): void;
}

export interface HintBar {
  readonly element: HTMLElement;
  render(hints: readonly Hint[]): void;
}

/**
 * The hint bar at the search window's foot (#1695): the keys that work now,
 * each a button that does the same, so the mouse teaches the keyboard. The
 * box keeps the keys, and the bar is drawn again only when its hints
 * change, so nothing moves under the pointer.
 */
export function createHintBar(): HintBar {
  const element = el('div', { className: 'palette-hints' });
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', 'Keys');
  let drawn = '';
  let current: readonly Hint[] = [];

  function render(hints: readonly Hint[]): void {
    current = hints;
    const key = hints.map((hint) => `${hint.keys} ${hint.label}`).join('|');
    if (key === drawn) return;
    drawn = key;
    element.replaceChildren(
      ...hints.map((hint, index) => {
        const press = el(
          'button',
          {
            type: 'button',
            className: 'quiet small palette-hint',
            tabIndex: -1,
          },
          el('kbd', { textContent: hint.keys }),
          ` ${hint.label}`,
        );
        press.addEventListener('mousedown', (event) => event.preventDefault());
        // The hints can change since drawn (another row's second action).
        press.addEventListener('click', () => current[index]?.run());
        return press;
      }),
    );
  }

  return { element, render };
}
