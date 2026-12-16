import { el } from '../dom.ts';

/**
 * **Set up after cloning** (#1081): off until ticked, since installing runs
 * the repository's own scripts. The host runs the repository's setup
 * command, or the one its lock file suggests, once the clone is linked; a
 * failure leaves the clone whole, with a warning.
 */
export function createSetupBox(): {
  readonly input: HTMLInputElement;
  readonly label: HTMLElement;
} {
  const input = el('input', {
    type: 'checkbox',
    id: 'clone-setup',
  });
  const label = el(
    'label',
    { htmlFor: input.id, className: 'clone-setup' },
    input,
    el('span', {
      textContent:
        'Set up after cloning: runs the install command its lock file suggests, which can run the repository’s own scripts',
    }),
  );
  return { input, label };
}
