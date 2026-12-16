import { connectionSettings } from '../connection-checks.ts';
import { button, el } from '../dom.ts';
import { identitySetup } from './identity-setup.ts';

/** Antigravity has one sign-in on this computer, even when the identity changes. */
export function antigravityAccount(
  openSettings: (target: string) => void,
  /** Where it shows, so the three notes never share a focus key. */
  place: 'settings' | 'form' | 'header',
) {
  const link = button('Gemini CLI connections', () =>
    openSettings(connectionSettings('gemini')),
  );
  const element = el(
    'p',
    { className: 'hint antigravity-account', hidden: true },
    place === 'header'
      ? 'Antigravity CLI works as this computer’s Google account, whatever the identity. For another account, use Gemini CLI on its own connection (open '
      : 'Antigravity CLI signs in as this computer’s Google account for every identity, so this identity gets no account of its own. To work as another Google account, run Gemini CLI on its own connection (open ',
    link,
    place === 'header'
      ? ').'
      : '). To change the Antigravity account itself, sign in again with agy in a terminal; that changes it for every identity.',
  );
  return {
    element,
    show(identityId: string | undefined) {
      const setup = identitySetup();
      element.hidden = !setup || !identityId || identityId === setup.defaultId;
      if (identityId)
        link.dataset.focusKey = `${place}:${identityId}:antigravity`;
    },
  };
}
