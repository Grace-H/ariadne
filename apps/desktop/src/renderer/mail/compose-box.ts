import {
  MAX_MAIL_FIELD_CHARS,
  MAX_MAIL_REPLY_CHARS,
  type MailAddress,
  type MailDraft,
  type MailNew,
  type MailScheduled,
  onlyRejected,
} from '@ariadne/contracts';
import { armOnce } from '../armed-button.ts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { isBusy, setBusy } from './busy.ts';
import { createDraftKeeper, type DraftKeeper } from './draft-keeper.ts';
import { createLaterMenu, laterWords } from './later-menu.ts';
import {
  createRecipientFields,
  markInvalid,
  sayInStatus,
  readFields,
  type RecipientFields,
} from './recipient-fields.ts';

/** What the compose box asks of the Mail view. */
export interface ComposeActions {
  sendNew(draft: MailNew): Promise<{ sentAt: string; rejected: string[] }>;
  /** Keeps the new mail to go out at `sendAt`, in place of its draft. */
  scheduleNew(draft: MailNew, sendAt: string): Promise<MailScheduled>;
  /** Keeps what is typed as a draft: a new one without `id`. */
  saveNewDraft(
    draft: Pick<MailDraft, 'to' | 'cc' | 'bcc' | 'subject' | 'text'> & {
      id?: string | undefined;
    },
  ): Promise<MailDraft>;
  deleteDraft(id: string): Promise<null>;
  /** The addresses To, Cc and Bcc can suggest, newest first. */
  addresses(): readonly MailAddress[];
  /**
   * The box is done: the mail went to `sentTo`, was scheduled (`said`
   * says for when), or was discarded.
   */
  composed(sentTo?: string[], said?: string): void;
}

export interface ComposeBox {
  readonly element: HTMLElement;
  /** Refreshes an untouched new mail when the account changes. */
  prepare(signature: string): void;
  /** Puts the keyboard in the first field still empty, else in the text. */
  focus(): void;
  /** Shows a kept draft in the fields, after keeping what they held. */
  load(draft: MailDraft): void;
  /** The kept draft the fields hold, if any. */
  draftId(): string | undefined;
  /**
   * Keeps what is typed now, as when the view hides or the window closes;
   * resolves to whether the workspace holds it.
   */
  flush(): Promise<boolean>;
}

/** The fields of a new mail. */
interface Fields {
  recipients: RecipientFields;
  subject: HTMLInputElement;
  text: HTMLTextAreaElement;
  forward: HTMLDetailsElement;
  /** A mail is on its way: the fields are read-only until it lands. */
  sending: boolean;
  /** Names this mail's send, so pressing Send again after a timeout sends nothing twice. */
  operationId: string;
  initial: string;
  say(words: string): void;
  /** Keeps what is typed as a draft in the workspace. */
  keeper: DraftKeeper;
}

/** Makes the fields read-only while a mail goes out, so nothing typed is lost. */
function lock(fields: Fields, on: boolean): void {
  fields.sending = on;
  fields.recipients.lock(on);
  for (const field of [fields.subject, fields.text]) {
    field.readOnly = on;
    if (on) field.setAttribute('aria-busy', 'true');
    else field.removeAttribute('aria-busy');
  }
}

/** The draft as the host takes it, or what is wrong and where. */
function draftOf(
  fields: Fields,
): { draft: MailNew } | { problem: string; field: HTMLElement } {
  const read = readFields(fields.recipients.texts());
  if ('problem' in read)
    return {
      problem: read.problem,
      field: fields.recipients.inputs[read.field],
    };
  if (
    fields.forward.hidden &&
    (!fields.text.value.trim() || fields.text.value === fields.initial)
  )
    return { problem: 'Write something to send first.', field: fields.text };
  return {
    draft: {
      ...read.recipients,
      ...(fields.forward.hidden ? {} : { forwarding: true }),
      subject: fields.subject.value,
      text: fields.text.value,
    },
  };
}

function clear(fields: Fields): void {
  fields.recipients.set({ to: '', cc: '', bcc: '' });
  fields.subject.value = '';
  fields.text.value = '';
  fields.initial = '';
  fields.operationId = crypto.randomUUID();
  fields.say('');
  fields.forward.hidden = true;
  fields.forward.replaceChildren();
  fields.keeper.forget();
}

function untouched(fields: Fields, recipients = fields.recipients.texts()) {
  return (
    fields.text.value === fields.initial &&
    !fields.subject.value &&
    !Object.values(recipients).some(Boolean)
  );
}

/** What the fields hold, as a draft keeps it. */
function typed(fields: Fields) {
  const recipients = fields.recipients.texts();
  return {
    ...recipients,
    subject: fields.subject.value,
    text: untouched(fields, recipients) ? '' : fields.text.value,
  };
}

/** The mail as it would go out, or undefined once it said what is wrong. */
function ready(fields: Fields): MailNew | undefined {
  const checked = draftOf(fields);
  if ('draft' in checked) return checked.draft;
  fields.say(checked.problem);
  markInvalid(checked.field);
  checked.field.focus();
  return undefined;
}

/**
 * The mail went to some and the server refused the rest: the fields keep
 * the words and now name only those it refused, so pressing Send again
 * never reaches the others twice.
 */
function retryOnly(
  fields: Fields,
  sent: MailNew,
  rejected: readonly string[],
): void {
  const only = onlyRejected(sent, rejected);
  fields.recipients.set({
    to: only.to.join(', '),
    cc: only.cc.join(', '),
    bcc: only.bcc.join(', '),
  });
  fields.operationId = crypto.randomUUID();
  fields.keeper.flush();
  fields.say(
    `Not delivered to ${rejected.join(', ')}. The mail went to everyone else. Press Send to try only them.`,
  );
}

/**
 * Sends or schedules what the fields hold, keeping a draft on its way
 * first so the one that goes takes it along. What was typed stays in the
 * fields when it fails, to try again.
 */
function goOut<T>(
  fields: Fields,
  send: HTMLButtonElement,
  {
    saying,
    out,
    done,
    refused,
  }: {
    saying: string;
    out(draft: MailNew): Promise<T>;
    done(draft: MailNew, answer: T): void;
    /** Who the server refused while it took the mail for the rest. */
    refused?(answer: T): string[];
  },
): void {
  if (isBusy(send)) return;
  const checked = ready(fields);
  if (!checked) return;
  setBusy(send, true);
  lock(fields, true);
  fields.say(saying);
  let draft = checked;
  fields.keeper
    .settle()
    .then(() => {
      const draftId = fields.keeper.id();
      draft = draftId === undefined ? draft : { ...draft, draftId };
      return out(draft);
    })
    .then((answer) => {
      lock(fields, false);
      const rejected = refused?.(answer) ?? [];
      if (rejected.length > 0) return retryOnly(fields, draft, rejected);
      clear(fields);
      done(draft, answer);
    })
    .catch((error: unknown) => {
      lock(fields, false);
      fields.say(errorText(error));
    })
    .finally(() => setBusy(send, false));
}

/** Sends on a second press, with what the fields hold then. */
function sendButton(
  fields: Fields,
  actions: ComposeActions,
): HTMLButtonElement {
  const send = button('Send', () => undefined, { className: 'primary small' });
  armOnce(send, {
    armedText: 'Send now?',
    armedLabel: 'Send now, press again to send this mail',
    onConfirm: () =>
      goOut(fields, send, {
        saying: 'Sending…',
        out: (draft) =>
          actions.sendNew({ ...draft, operationId: fields.operationId }),
        refused: (answer) => answer.rejected,
        done: (draft) =>
          actions.composed([...draft.to, ...draft.cc, ...draft.bcc]),
      }),
  });
  return send;
}

/** Send later: a menu of times; the mail goes into Scheduled. */
function sendLaterMenu(
  fields: Fields,
  actions: ComposeActions,
  send: HTMLButtonElement,
): HTMLElement {
  return createLaterMenu({
    text: 'Send later',
    name: 'Send later',
    title: 'Pick when it goes out; it waits under Scheduled until then',
    within: () => send.closest('.mail-pane'),
    choose: (at) =>
      goOut(fields, send, {
        saying: 'Scheduling…',
        out: (draft) => actions.scheduleNew(draft, at.toISOString()),
        done: (_draft, scheduled) =>
          actions.composed(
            undefined,
            `Scheduled for ${laterWords(new Date(scheduled.sendAt))}. It waits under Scheduled until then.`,
          ),
      }),
  }).element;
}

function discardButton(
  fields: Fields,
  actions: ComposeActions,
): HTMLButtonElement {
  const discard = button('Discard', () => undefined, {
    className: 'quiet small',
  });
  armOnce(discard, {
    armedText: 'Discard?',
    armedLabel: 'Discard, press again to delete this mail',
    onConfirm: () => {
      if (fields.sending) {
        fields.say('Wait until the mail is sent.');
        return;
      }
      fields.keeper.discard();
      clear(fields);
      actions.composed();
    },
  });
  return discard;
}

function labelled(text: string, field: HTMLElement): HTMLElement {
  return el(
    'div',
    { className: 'mail-compose-row' },
    el('label', { htmlFor: field.id, textContent: text }),
    field,
  );
}

/**
 * A new mail: To, Cc, Bcc, Subject and the text, in place of the open
 * message. The address fields suggest people the inbox holds mail from.
 * Nothing goes out until the user presses Send twice, and only to the
 * addresses in those fields. What is typed stays while the view lives,
 * also when a message is opened meanwhile.
 */
export function createComposeBox(actions: ComposeActions): ComposeBox {
  const status = el('p', {
    id: 'mail-compose-status',
    className: 'mail-reply-status',
  });
  status.setAttribute('role', 'status');
  const recipients = createRecipientFields({
    idPrefix: 'mail-compose',
    addresses: () => actions.addresses(),
  });
  const fields: Fields = {
    recipients,
    subject: el('input', {
      id: 'mail-compose-subject',
      className: 'field',
      type: 'text',
      maxLength: MAX_MAIL_FIELD_CHARS,
    }),
    text: el('textarea', {
      id: 'mail-compose-text',
      className: 'field mail-compose-text',
      rows: 12,
      spellcheck: true,
      maxLength: MAX_MAIL_REPLY_CHARS,
    }),
    forward: el('details', { hidden: true, className: 'mail-forward-preview' }),
    sending: false,
    operationId: crypto.randomUUID(),
    initial: '',
    say: (words) => sayInStatus(status, words),
    keeper: createDraftKeeper({
      save: (draft) => actions.saveNewDraft(draft),
      remove: (id) => actions.deleteDraft(id),
      typed: () => typed(fields),
      onError: (error) => fields.say(`Not kept: ${errorText(error)}`),
    }),
  };
  const send = sendButton(fields, actions);
  const element = el(
    'section',
    { className: 'mail-pane mail-compose' },
    el('h2', { className: 'mail-subject', textContent: 'New mail' }),
    ...recipients.rows,
    labelled('Subject', fields.subject),
    labelled('Message', fields.text),
    fields.forward,
    el(
      'div',
      { className: 'mail-reply-actions' },
      discardButton(fields, actions),
      sendLaterMenu(fields, actions, send),
      send,
    ),
    status,
  );
  element.setAttribute('aria-label', 'New mail');
  const { to } = recipients.inputs;
  for (const field of [
    ...Object.values(recipients.inputs),
    fields.subject,
    fields.text,
  ]) {
    field.setAttribute('aria-describedby', status.id);
    // Kept a moment after typing stops, and at once on leaving a field.
    field.addEventListener('input', () => {
      if (!fields.sending) fields.keeper.typed();
    });
    field.addEventListener('blur', () => {
      if (!fields.sending) fields.keeper.flush();
    });
  }
  return {
    element,
    prepare(signature) {
      if (fields.initial === signature || fields.sending || fields.keeper.id())
        return;
      if (!untouched(fields)) return;
      fields.initial = signature;
      fields.text.value = signature;
      fields.text.setSelectionRange(0, 0);
    },
    focus() {
      const empty = [to, fields.subject].find((field) => !field.value.trim());
      (empty ?? fields.text).focus();
    },
    load(draft) {
      if (fields.sending) {
        fields.say('Wait until the mail is sent.');
        return;
      }
      fields.keeper.flush();
      recipients.set(draft);
      fields.subject.value = draft.subject;
      fields.initial = '';
      fields.text.value = draft.text;
      const { forward } = draft;
      fields.forward.hidden = !forward;
      fields.forward.open = false;
      fields.forward.replaceChildren();
      if (forward)
        fields.forward.append(
          el('summary', {
            textContent: ['Forwarded message', ...forward.names].join(' · '),
          }),
          el('p', { textContent: forward.preview }),
        );
      fields.say(
        draft.writtenBy
          ? `Written by ${draft.writtenBy}. Read it through before you send it.`
          : '',
      );
      fields.keeper.follow(draft.id, typed(fields));
    },
    draftId: () => fields.keeper.id(),
    // A mail going out is the host's to keep or give back.
    flush: () =>
      fields.sending ? Promise.resolve(true) : fields.keeper.settle(),
  };
}
