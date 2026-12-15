import { windowKeyParts } from '../../browser-tabs/shortcuts.ts';
import { keyLabel, type CommandKey } from '../commands/registry.ts';
import { el } from '../dom.ts';
import { setIcon, type IconName } from '../icons.ts';
import { $, isMac } from '../shell.ts';
import { didAction } from '../tips/actions.ts';

/** Where on the rail a view's button goes (docs/design.md, Project rail). */
export type RailPlace = 'apps' | 'foot';

/** What a rail button shows: a view's icon, name and key. */
export interface RailButtonSpec {
  name: string;
  label: string;
  icon: IconName;
  /** The view's command key, such as `shift+l`. */
  key?: CommandKey;
  rail: RailPlace;
}

/** A command key as `aria-keyshortcuts` names it: `Control+Shift+L`. */
function ariaKeys(key: CommandKey, mac: boolean): string {
  const { letter, shift } = windowKeyParts(key);
  return [mac ? 'Meta' : 'Control', ...(shift ? ['Shift'] : [])]
    .concat(letter.toUpperCase())
    .join('+');
}

/**
 * The rail button that opens a view in place of a sidebar row: an app
 * (Mail, Calendar, Browser) under Home and Needs you, or Usage at the
 * bottom beside Settings. Named by its label, with its key in the tooltip.
 */
export function railViewButton(
  spec: RailButtonSpec,
  onClick: () => void,
): HTMLButtonElement {
  const mac = isMac();
  const button = el('button', {
    id: `open-${spec.name}`,
    className: 'rail-button',
    type: 'button',
  });
  setIcon(
    button,
    spec.icon,
    spec.label,
    spec.key ? keyLabel(spec.key, mac) : undefined,
  );
  if (spec.key)
    button.setAttribute('aria-keyshortcuts', ariaKeys(spec.key, mac));
  button.addEventListener('click', () => {
    didAction('rail-place-opened');
    onClick();
  });
  if (spec.rail === 'apps') $('.rail-apps').append(button);
  else $('#open-settings').before(button);
  return button;
}
