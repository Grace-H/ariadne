import { MAX_MAIL_SIGNATURE_CHARS, type MailStatus } from '@ariadne/contracts';
import { el } from '../dom.ts';

/** How long typing pauses before the signature is kept. */
const SAVE_AFTER_MS = 700;

/** The blank line belongs to the editable text, never added again at send time. */
export function signatureText(
  status: Pick<MailStatus, 'signature'> | undefined,
): string {
  const words = status?.signature?.slice(0, MAX_MAIL_SIGNATURE_CHARS).trimEnd();
  return words ? `\n\n${words}` : '';
}

/**
 * Settings > Mail's Signature: kept by the host for the connected account,
 * so every window, a backup and a reconnect of the same mailbox have it.
 */
export function signatureSetting({
  save,
  onError,
}: {
  save: (text: string) => Promise<unknown>;
  onError: (error: unknown) => void;
}) {
  const field = el('textarea', {
    id: 'settings-mail-signature',
    className: 'field',
    rows: 4,
    maxLength: MAX_MAIL_SIGNATURE_CHARS,
    disabled: true,
  });
  const status = el('p', { className: 'settings-status' });
  status.setAttribute('role', 'status');
  const element = el(
    'div',
    { className: 'settings-fields' },
    el(
      'h3',
      { className: 'settings-subhead' },
      el('label', { htmlFor: field.id, textContent: 'Signature' }),
    ),
    el('p', {
      className: 'settings-intro',
      textContent:
        'Plain text and links below new mail, replies and forwards. Leave blank for no signature.',
    }),
    field,
    status,
  );
  /** What the host holds, to tell a change from an echo of our own save. */
  let held = '';
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (field.disabled || field.value.trimEnd() === held) return;
    const text = field.value.trimEnd();
    held = text;
    save(text).then(
      () => {
        status.textContent = text ? 'Saved.' : 'Signature removed.';
      },
      (error: unknown) => {
        held = '\u0000';
        status.textContent =
          'Could not save the signature. Copy it before leaving.';
        onError(error);
      },
    );
  }
  field.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(flush, SAVE_AFTER_MS);
  });
  field.addEventListener('change', flush);
  return {
    element,
    /** Shows what the host holds, unless the user is typing in the field. */
    show(
      current: Pick<MailStatus, 'signature'> | undefined,
      signedIn: boolean,
    ) {
      field.disabled = !signedIn;
      if (!signedIn) {
        field.value = '';
        held = '';
        status.textContent = '';
        return;
      }
      held = current?.signature ?? '';
      if (document.activeElement !== field && timer === undefined)
        field.value = held;
    },
    /** Keeps what is typed before the view goes. */
    hide() {
      flush();
    },
  };
}
