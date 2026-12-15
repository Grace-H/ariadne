import type { ConnectionId } from '@ariadne/contracts';
import {
  checkConnectionsUnlessRecent,
  connectionSettings,
  onConnectionChecks,
  statusOf,
} from '../../connection-checks.ts';
import { wordsFor } from '../../sign-in-line.ts';
import { el } from '../../dom.ts';
import { nameOf } from '../../connection-names.ts';
import type { RunsContext } from './context.ts';

export interface AgentSignIn {
  /** The warning with its Sign in button; hidden while the agent can sign in. */
  readonly element: HTMLElement;
  /** Why a run with the chosen agent would fail now, if it would. */
  why(): string | undefined;
  /** Redraws after the agent or its connection changed. */
  show(): void;
  /** Called when the warning appeared or went, so buttons can say why. */
  onChange(listener: () => void): void;
  /** Asks for a check of the connections, unless one is recent. */
  check(): void;
}

/**
 * The warning under the New run form's agent choice: the chosen agent is
 * installed but not signed in, so its run would stop at once. It says so in
 * the words the assistant uses, with the same Sign in button, by the
 * window's last connection check (the one Settings shows). The form keeps
 * Start enabled: the check may be older than a sign-in done in a terminal.
 */
export function createAgentSignIn({
  context,
  connection,
  openSettings,
}: {
  context: Pick<RunsContext, 'api'>;
  connection: () => ConnectionId;
  openSettings: (target: string) => void;
}): AgentSignIn {
  const listeners: (() => void)[] = [];
  const text = el('span');
  const action = el('button', {
    type: 'button',
    className: 'small',
    textContent: 'Sign in',
    onclick: () => openSettings(connectionSettings(connection())),
  });
  const element = el(
    'div',
    { className: 'new-run-sign-in chat-error chat-sign-in-problem' },
    text,
    action,
  );
  element.id = 'new-run-sign-in';
  element.setAttribute('role', 'status');
  element.hidden = true;
  const ignore = () => {};

  /** The connection's last check says nobody is signed in to an installed tool. */
  function signedOut(): boolean {
    const status = statusOf(connection());
    return (
      status !== undefined && status.found !== null && status.signedIn === false
    );
  }

  function show(): void {
    const id = connection();
    const out = signedOut();
    if (out) {
      const { text: words } = wordsFor(
        { kind: 'signIn', connection: id, standing: 'problem' },
        { openConnection: () => {}, open: () => {} },
      );
      if (text.textContent !== words) text.textContent = words;
    } else if (element.contains(document.activeElement)) {
      // Kept while focused: the keyboard isn't dropped on the way out.
      return;
    }
    const was = element.hidden;
    element.hidden = !out;
    if (was !== element.hidden) for (const listener of listeners) listener();
  }

  function check(): void {
    checkConnectionsUnlessRecent(context.api).catch(ignore);
  }

  onConnectionChecks(show);
  // The user may have signed in elsewhere: look again on coming back.
  window.addEventListener('focus', () => {
    if (element.isConnected && !element.hidden) check();
  });

  return {
    element,
    show,
    check,
    onChange: (listener) => listeners.push(listener),
    why: () =>
      signedOut()
        ? `${nameOf(connection())} is not signed in, so this run would stop at once. Sign in first.`
        : undefined,
  };
}
