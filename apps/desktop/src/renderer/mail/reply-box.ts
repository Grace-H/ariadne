import {
  allRecipients,
  MAX_MAIL_REPLY_CHARS,
  type MailAddress,
  type MailMessage,
  type MailReply,
  type MailReplySent,
  type MailReplyHead,
  type MailReplyDraft,
  type MailReplyKind,
  type MailReplySend,
  type MailScheduled,
} from '@ariadne/contracts';
import { armOnce } from '../armed-button.ts';
import { button, el } from '../dom.ts';
import { errorText } from '../error-text.ts';
import { latestAnswer } from '../latest-answer.ts';
import { isBusy, setBusy } from './busy.ts';
import { createLaterMenu, laterWords } from './later-menu.ts';
import {
  createReplySaver,
  type ReplyDraftState,
  type ReplySaver,
} from './reply-saver.ts';
import {
  createRecipientFields,
  markInvalid,
  readFields,
  recipientsPhrase,
  type RecipientFields,
} from './recipient-fields.ts';
import { senderLine, senderName } from './sender.ts';

/** What the reply box asks the host to do for its message. */
export interface ReplyActions {
  signature?(): string;
  writeDraft(id: number): Promise<{ draft: string }>;
  /** A reply of `kind`: its fields by the message's headers. */
  reply(id: number, kind: MailReplyKind): Promise<MailReply>;
  saveDraft(
    id: number,
    draft: string | null,
    head: MailReplyHead,
  ): Promise<unknown>;
  send(asked: MailReplySend): Promise<MailReplySent>;
  /** Keeps the reply to go out at `sendAt`, in place of its draft. */
  scheduleReply(asked: MailReplySend, sendAt: string): Promise<MailScheduled>;
  /** The addresses To, Cc and Bcc can suggest, newest first. */
  addresses(): readonly MailAddress[];
}

export interface ReplyBox {
  readonly element: HTMLElement;
  /** The message it answers or forwards. */
  readonly messageId: number;
  /**
   * Shows the form as `kind`. Another kind than the one shown takes the
   * addresses the message's headers give for it and keeps the text.
   * `focus` puts the keyboard in it.
   */
  start(kind: MailReplyKind, focus: boolean): void;
  /** The reply as the form holds it now, for when the form comes back. */
  reply(): MailReply;
  follow(reply: MailReplyDraft | null): void;
  /** Has the AI write the reply, as the form's Draft reply does. */
  writeDraft(): void;
  /**
   * Saves what is typed now rather than after the pause; resolves to
   * whether the host holds it.
   */
  flush(): Promise<boolean>;
  /** Saves what is typed, as `flush`; the box is about to go. */
  dispose(): Promise<boolean>;
}

export interface ReplyBoxOptions {
  actions: ReplyActions;
  /** Says what happened, in a status line that outlives the box. */
  say(words: string): void;
  /** That status line's id, which describes the recipient fields. */
  statusId: string;
  /**
   * The box is done: its mail went out (the host's reply after it), or it
   * was discarded.
   */
  closed(sent?: MailReply): void;
}

/** How long Draft reply waits for the press that replaces typed text. */
const CONFIRM_MS = 3000;

/** The form's parts and where it stands. */
interface Parts {
  message: MailMessage;
  options: ReplyBoxOptions;
  kind: MailReplyKind;
  recipients: RecipientFields;
  text: HTMLTextAreaElement;
  initial: string;
  title: HTMLElement;
  subject: HTMLElement;
  /** Says the message asks replies to go elsewhere. */
  asked: HTMLElement;
  /** What goes out below the user's words. */
  below: HTMLElement;
  write: HTMLButtonElement;
  box: HTMLElement;
  /** The subject and Reply-To the host last gave, kept while a kind loads. */
  shown: Pick<MailReply, 'subject' | 'replyTo'>;
  saver: ReplySaver;
  /** Being sent or scheduled: the host keeps or gives back the draft. */
  goingOut: boolean;
  /** The message is no longer shown: late answers change nothing. */
  gone: boolean;
  /** Names this form's send, so pressing Send again after a timeout sends nothing twice. */
  operationId: string;
  /**
   * The fields came from the host for the kind shown: a saved draft, or
   * an answer to `mail.reply`. Until then a start asks for them.
   */
  fetched: boolean;
  waiting: MailReplyDraft | null | undefined;
}

const TITLES: Record<MailReplyKind, (from: string) => string> = {
  reply: (from) => `Reply to ${from}`,
  replyAll: (from) => `Reply all to ${from}’s message`,
  forward: (from) => `Forward ${from}’s message`,
};

/** The draft as it would be saved: null when there is nothing worth keeping. */
function draftOf(parts: Parts): ReplyDraftState {
  const head = { kind: parts.kind, ...parts.recipients.texts() };
  const text = parts.text.value;
  const addressed = [head.to, head.cc, head.bcc].some((field) => field.trim());
  const keep =
    (text !== parts.initial && text.trim() !== '') ||
    (parts.kind === 'forward' && addressed);
  return { draft: keep ? text : null, head };
}

/** Saves the form when it differs from what the host holds. */
const save = (parts: Parts) => void parts.saver.save();

/**
 * Saves sent and not answered yet, or waiting for the pause. The host
 * answers a save after it told every window about it (this one too), so
 * what arrives meanwhile is this form's own echo or older than the save,
 * and is ignored.
 */
function replySaver(
  parts: () => Parts,
  reply: Pick<MailReply, 'draft' | 'kind' | 'to' | 'cc' | 'bcc'>,
) {
  return createReplySaver({
    initial: {
      draft: reply.draft,
      head: { kind: reply.kind, to: reply.to, cc: reply.cc, bcc: reply.bcc },
    },
    current: () => draftOf(parts()),
    send: ({ draft, head }) =>
      parts().options.actions.saveDraft(parts().message.id, draft, head),
    editing: () => (parts().waiting = undefined),
    saved: ({ draft }) => {
      if (!parts().gone && draft !== null) parts().options.say('Draft saved.');
    },
    failed: (error) => parts().options.say(errorText(error)),
  });
}

/** The words that change with the kind: title, subject and what goes below. */
function label(parts: Parts, reply: Pick<MailReply, 'subject' | 'replyTo'>) {
  const { message, kind } = parts;
  parts.shown = reply;
  parts.title.textContent = TITLES[kind](senderName(message));
  parts.subject.textContent = `Subject: ${reply.subject}`;
  const asked = kind !== 'forward' ? reply.replyTo : null;
  parts.asked.hidden = asked === null;
  parts.asked.textContent = asked
    ? `This message asks for replies to ${senderLine(asked)}, not to ${message.from.address || 'the sender'}.`
    : '';
  const files = message.attachments.map((file) => file.name);
  parts.below.textContent =
    kind !== 'forward'
      ? 'The message you answer goes out quoted below your reply.'
      : files.length > 0
        ? `The message goes out below your words, with its files: ${files.join(', ')}.`
        : 'The message goes out below your words.';
  parts.write.hidden = kind === 'forward';
}

/**
 * Has the AI write the draft; the field is read-only until it lands. Over
 * text the user wrote it asks for a second press, since the draft replaces it.
 */
function writeButton(current: () => Parts): HTMLButtonElement {
  let confirmUntil = 0;
  const write = button(
    'Draft reply',
    () => {
      const now = current();
      const { text, options } = now;
      if (isBusy(write)) return;
      if (
        text.value !== now.initial &&
        text.value.trim() &&
        Date.now() > confirmUntil
      ) {
        confirmUntil = Date.now() + CONFIRM_MS;
        write.textContent = 'Replace draft?';
        options.say('Press again to replace your reply with a new draft.');
        setTimeout(() => (write.textContent = 'Draft reply'), CONFIRM_MS);
        return;
      }
      confirmUntil = 0;
      write.textContent = 'Draft reply';
      save(now);
      setBusy(write, true);
      text.readOnly = true;
      text.setAttribute('aria-busy', 'true');
      options.say('Writing a draft…');
      options.actions
        .writeDraft(now.message.id)
        .then(({ draft }) => {
          if (now.gone) return;
          const suffix =
            now.initial && text.value.endsWith(now.initial) ? now.initial : '';
          text.value = draft + suffix;
          text.setSelectionRange(draft.length, draft.length);
          // The host kept the text; the kind and fields go with it now.
          now.saver.stale();
          save(now);
          text.focus();
          options.say(
            'Draft written. Read it and change what you like before sending.',
          );
        })
        .catch((error: unknown) => options.say(errorText(error)))
        .finally(() => {
          setBusy(write, false);
          text.readOnly = false;
          text.removeAttribute('aria-busy');
        });
    },
    {
      className: 'quiet small',
      title: 'Have AI write a reply from the message and your workspace',
    },
  );
  return write;
}

/** Locks the fields while the mail goes out, so nothing typed is lost. */
function lock(parts: Parts, on: boolean): void {
  parts.goingOut = on;
  parts.recipients.lock(on);
  parts.text.readOnly = on;
  if (on) parts.text.setAttribute('aria-busy', 'true');
  else parts.text.removeAttribute('aria-busy');
}

/** The mail as it goes out, or what is wrong and where. */
function outgoing(
  parts: Parts,
): { send: MailReplySend } | { problem: string; field: HTMLElement } {
  const read = readFields(parts.recipients.texts());
  if ('problem' in read)
    return {
      problem: read.problem,
      field: parts.recipients.inputs[read.field],
    };
  const text = parts.text.value;
  if (parts.kind !== 'forward' && (!text.trim() || text === parts.initial))
    return { problem: 'Write something to send first.', field: parts.text };
  return {
    send: { id: parts.message.id, kind: parts.kind, ...read.recipients, text },
  };
}

/** The mail as it would go out, or undefined once it said what is wrong. */
function ready(parts: Parts): MailReplySend | undefined {
  const checked = outgoing(parts);
  if ('send' in checked) return checked.send;
  parts.options.say(checked.problem);
  markInvalid(checked.field);
  checked.field.focus();
  return undefined;
}

/**
 * Send later: a menu of times; the reply goes into Scheduled with what
 * the form holds, and the form closes.
 */
function sendLaterMenu(parts: Parts, send: HTMLButtonElement): HTMLElement {
  const { options } = parts;
  const menu = createLaterMenu({
    text: 'Send later',
    name: 'Send later',
    title: 'Pick when it goes out; it waits under Scheduled until then',
    within: () => parts.box.closest('.mail-pane'),
    choose: (at) => {
      if (isBusy(send) || isBusy(parts.write)) return;
      const asked = ready(parts);
      if (!asked) return;
      parts.saver.stop();
      setBusy(send, true);
      lock(parts, true);
      options.say('Scheduling…');
      options.actions
        .scheduleReply(asked, at.toISOString())
        .then((scheduled) => {
          options.say(
            `Scheduled for ${laterWords(new Date(scheduled.sendAt))}. It waits under Scheduled until then.`,
          );
          parts.gone = true;
          options.closed();
        })
        .catch((error: unknown) => options.say(errorText(error)))
        .finally(() => {
          setBusy(send, false);
          lock(parts, false);
        });
    },
  });
  return menu.element;
}

/** Sends on a second press, with what the form holds then. */
function sendButton(parts: Parts): HTMLButtonElement {
  const { options } = parts;
  const send = button('Send', () => undefined, { className: 'primary small' });
  armOnce(send, {
    armedText: 'Send now?',
    armedLabel: 'Send now, press again to send this mail',
    onConfirm: () => {
      if (isBusy(send) || isBusy(parts.write)) return;
      const asked = ready(parts);
      if (!asked) return;
      parts.saver.stop();
      setBusy(send, true);
      lock(parts, true);
      const forward = asked.kind === 'forward';
      options.say(forward ? 'Forwarding…' : 'Sending…');
      options.actions
        .send({ ...asked, operationId: parts.operationId })
        .then((next) => {
          if (next.rejected.length > 0) {
            // It went to the others: the form stays, addressed only to
            // those the server refused, so Send never reaches anyone twice.
            parts.recipients.set(next);
            parts.operationId = crypto.randomUUID();
            parts.saver.hostHolds(draftOf(parts));
            options.say(
              `Not delivered to ${next.rejected.join(', ')}. It went to everyone else. Press Send to try only them.`,
            );
            return;
          }
          // Said even when the user moved on meanwhile: it went out.
          const who = recipientsPhrase(allRecipients(asked));
          options.say(
            forward ? `Forwarded to ${who}.` : `Reply sent to ${who}.`,
          );
          parts.gone = true;
          options.closed(next);
        })
        .catch((error: unknown) => {
          // The host kept the form as the draft, so nothing typed is lost.
          parts.saver.hostHolds(draftOf(parts));
          options.say(errorText(error));
        })
        .finally(() => {
          setBusy(send, false);
          lock(parts, false);
        });
    },
  });
  return send;
}

function discardButton(parts: Parts): HTMLButtonElement {
  const discard = button('Discard', () => undefined, {
    className: 'quiet small',
  });
  armOnce(discard, {
    armedText: 'Discard?',
    armedLabel: 'Discard, press again to delete this draft',
    onConfirm: () => {
      parts.text.value = '';
      parts.recipients.set({ to: '', cc: '', bcc: '' });
      save(parts);
      parts.gone = true;
      parts.options.say('Draft discarded.');
      parts.options.closed();
    },
  });
  return discard;
}

/** Takes the fields the message's headers give a reply of `kind`, keeping the text. */
function switchKind(
  parts: Parts,
  kind: MailReplyKind,
  answers: ReturnType<typeof latestAnswer>,
): void {
  const { to } = parts.recipients.inputs;
  // A save waiting now would keep the old fields under the new kind.
  parts.saver.stop();
  const asked = answers.ask();
  parts.recipients.lock(true);
  parts.options.actions.reply(parts.message.id, kind).then(
    (reply) => {
      if (asked.stale()) return;
      parts.kind = kind;
      parts.fetched = true;
      parts.recipients.lock(false);
      parts.recipients.set(reply);
      label(parts, reply);
      save(parts);
      // A forward starts with nobody: the keyboard goes to To, unless the
      // user already began typing.
      if (
        document.activeElement === parts.text &&
        (!parts.text.value || parts.text.value === parts.initial) &&
        !to.value.trim()
      )
        to.focus();
    },
    (error: unknown) => {
      if (asked.stale()) return;
      parts.recipients.lock(false);
      parts.options.say(errorText(error));
    },
  );
}

// A move between fields keeps the form under the user's control. Recheck
// after focus settles, and let any local edit supersede the waiting draft.
function followDraft(parts: Parts): ReplyBox['follow'] {
  function apply() {
    if (
      parts.gone ||
      parts.waiting === undefined ||
      parts.box.contains(document.activeElement)
    )
      return;
    const reply = parts.waiting;
    parts.waiting = undefined;
    if (reply === null) {
      if (draftOf(parts).draft !== null) {
        parts.gone = true;
        parts.options.closed();
      }
      return;
    }
    parts.kind = reply.kind;
    parts.fetched = true;
    parts.text.value = reply.draft;
    parts.recipients.set(reply);
    label(parts, { subject: reply.subject, replyTo: parts.shown.replyTo });
    parts.saver.hostHolds(draftOf(parts));
  }
  parts.box.addEventListener('focusout', (event) => {
    if (
      event.relatedTarget instanceof Node &&
      parts.box.contains(event.relatedTarget)
    )
      return;
    queueMicrotask(apply);
  });
  return (reply) => {
    if (
      parts.text.readOnly ||
      parts.recipients.inputs.to.readOnly ||
      parts.saver.busy()
    )
      return;
    parts.waiting = reply;
    apply();
  };
}

/**
 * The reply to, reply to all or forward of one message: To, Cc and Bcc
 * that suggest past senders, and a plain text field the AI can fill and
 * the user edits, all saved as a draft while they type. Nothing goes out
 * until the user presses Send twice, and only to the addresses the fields
 * hold; they start as the message's headers give them.
 */
export function createReplyBox(
  message: MailMessage,
  options: ReplyBoxOptions,
): ReplyBox {
  const { reply } = message;
  const initial =
    reply.draft === null ? (options.actions.signature?.() ?? '') : '';
  const text = el('textarea', {
    id: 'mail-reply-text',
    className: 'mail-reply-text',
    rows: 8,
    spellcheck: true,
    maxLength: MAX_MAIL_REPLY_CHARS,
    value: reply.draft ?? initial,
  });
  if (initial) text.setSelectionRange(0, 0);
  const recipients = createRecipientFields({
    idPrefix: 'mail-reply',
    addresses: () => options.actions.addresses(),
  });
  recipients.set(reply);
  // A field at fault is described by the status line that says why.
  for (const field of Object.values(recipients.inputs))
    field.setAttribute('aria-describedby', options.statusId);
  const meta = (hidden = false) => el('p', { className: 'mail-meta', hidden });
  const title = el('p', {
    id: 'mail-reply-title',
    className: 'mail-reply-title',
  });
  const parts: Parts = {
    message,
    options,
    kind: reply.kind,
    recipients,
    text,
    initial,
    title,
    subject: meta(),
    asked: meta(true),
    below: meta(),
    write: writeButton(() => parts),
    box: el('section', { className: 'mail-reply', hidden: true }),
    shown: reply,
    saver: replySaver(() => parts, reply),
    goingOut: false,
    gone: false,
    operationId: crypto.randomUUID(),
    fetched: reply.draft !== null,
    waiting: undefined,
  };
  parts.box.setAttribute('aria-labelledby', title.id);
  const send = sendButton(parts);
  label(parts, reply);
  if (reply.draft !== null && reply.writtenBy)
    options.say(
      `Written by ${reply.writtenBy}. Check who it goes to and read it through before you send it.`,
    );
  parts.box.append(
    title,
    ...recipients.rows,
    parts.asked,
    parts.subject,
    el(
      'div',
      { className: 'mail-compose-row' },
      el('label', { htmlFor: text.id, textContent: 'Message' }),
      text,
    ),
    parts.below,
    el(
      'div',
      { className: 'mail-reply-actions' },
      parts.write,
      discardButton(parts),
      sendLaterMenu(parts, send),
      send,
    ),
  );
  for (const field of [...Object.values(recipients.inputs), text]) {
    field.addEventListener('input', () => parts.saver.soon());
    field.addEventListener('blur', () => save(parts));
  }
  const kinds = latestAnswer(() => !parts.gone);
  return {
    element: parts.box,
    messageId: message.id,
    follow: followDraft(parts),
    start(kind, focus) {
      if (kind !== parts.kind || !parts.fetched) switchKind(parts, kind, kinds);
      parts.box.hidden = false;
      if (!focus) return;
      const { to } = recipients.inputs;
      (to.value.trim() ? text : to).focus();
    },
    reply: () => {
      const { draft, head } = draftOf(parts);
      return { ...reply, ...parts.shown, ...head, draft };
    },
    writeDraft: () => parts.write.click(),
    // Once sent or discarded, or while it goes out, there is nothing to
    // keep: a save then could bring back a draft the send dropped.
    flush: () =>
      parts.gone || parts.goingOut ? Promise.resolve(true) : parts.saver.save(),
    dispose() {
      if (parts.gone) return Promise.resolve(true);
      const saved = parts.saver.save();
      parts.gone = true;
      kinds.drop();
      return saved;
    },
  };
}
