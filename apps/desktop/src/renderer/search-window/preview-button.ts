import { button } from '../dom.ts';
import { icon } from '../icons.ts';

/**
 * The preview's button in the filter row: a pressed state, a name that says
 * what pressing it does and the key in its tooltip. The box keeps the keys.
 */
export function previewButton(toggle: () => void, keys: string) {
  const element = button('', toggle, {
    className: 'quiet small palette-tool palette-preview-button',
    tabIndex: -1,
  });
  element.append(icon('panelRight'));
  element.addEventListener('mousedown', (event) => event.preventDefault());
  return {
    element,
    paint(on: boolean): void {
      const label = `${on ? 'Hide' : 'Show'} preview`;
      element.setAttribute('aria-pressed', String(on));
      element.setAttribute('aria-label', label);
      element.title = `${label} (${keys} I)`;
      element.dataset['on'] = String(on);
    },
  };
}
