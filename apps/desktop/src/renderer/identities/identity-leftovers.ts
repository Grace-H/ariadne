import type { IdentityLeftover } from '@ariadne/contracts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { latestAnswer } from '../latest-answer.ts';
import type { SettingsContext } from '../settings/settings-section.ts';

/** What the warning needs from Settings. */
type LeftoverApi = Pick<SettingsContext['api'], 'call' | 'onHostEvent'>;

/**
 * The warning under Settings › Identities for a deleted identity whose
 * GitHub could not be signed out: it names the account and the reason, and
 * Try again signs it out without the identity. Empty when nothing is left.
 */
export function createLeftovers(api: LeftoverApi): {
  element: HTMLElement;
  load: () => void;
} {
  const element = el('div', { className: 'identity-leftovers' });
  const asked = latestAnswer();
  let left: IdentityLeftover[] = [];
  /** Why the last Try again failed, per identity. */
  const failures = new Map<string, string>();
  const busy = new Set<string>();

  function draw(): void {
    const active = document.activeElement;
    const focus =
      active instanceof HTMLElement && element.contains(active)
        ? active.dataset.focusKey
        : undefined;
    element.replaceChildren(...left.map(warning));
    if (!focus) return;
    // The warning went with its fix: keep the keyboard in Identities.
    (
      element.querySelector<HTMLElement>(
        `[data-focus-key="${CSS.escape(focus)}"]`,
      ) ??
      element.querySelector<HTMLElement>('button:not(:disabled)') ??
      document.getElementById('identity-new-name')
    )?.focus();
  }

  function warning(item: IdentityLeftover): HTMLElement {
    const account = item.github
      ? `the GitHub account ${item.github}`
      : 'GitHub';
    const retry = button(busy.has(item.id) ? 'Trying…' : 'Try again', () =>
      tryAgain(item),
    );
    retry.className = 'quiet small';
    retry.disabled = busy.has(item.id);
    retry.dataset.focusKey = `${item.id}:leftover`;
    retry.setAttribute('aria-label', `Try again to sign out ${item.name}`);
    const why = failures.get(item.id) ?? item.reason;
    const box = el(
      'div',
      { className: 'identity-leftover' },
      el('p', {
        textContent: `${item.name} was deleted, but ${account} is still signed in to it: ${why.replace(/[.\s]*$/, '')}. Its sign-in folder stays on this computer until it signs out.`,
      }),
      retry,
    );
    box.setAttribute('role', 'alert');
    return box;
  }

  function tryAgain(item: IdentityLeftover): void {
    busy.add(item.id);
    failures.delete(item.id);
    draw();
    asked.drop();
    api.call('identities.cleanUpLeftover', { id: item.id }).then(
      (next) => {
        busy.delete(item.id);
        left = next;
        draw();
      },
      (error: unknown) => {
        busy.delete(item.id);
        failures.set(item.id, errorText(error));
        draw();
      },
    );
  }

  api.onHostEvent((event) => {
    if (event.event !== 'identities.leftovers') return;
    asked.drop();
    left = event.data;
    draw();
  });

  return {
    element,
    load() {
      const request = asked.ask();
      api.call('identities.leftovers').then(
        (next) => {
          if (request.stale()) return;
          left = next;
          draw();
        },
        () => {},
      );
    },
  };
}
