import {
  folderIdOf,
  onlyRejected,
  parseMailRecipient,
  type MailAddress,
  type MailFolder,
} from '@ariadne/contracts';
import type {
  MailNew,
  MailReply,
  MailReplyHead,
  MailReplyKind,
  MailReplySend,
  MailReplySent,
} from '@ariadne/contracts';
import { eq } from 'drizzle-orm';
import { mailForwards } from '../db/mail-schema.ts';
import type { WorkspaceDb } from '../db/index.ts';
import { RpcError } from '../rpc.ts';
import { forwardText, subjectFor, replyText } from './assist.ts';
import type { MailDrafts } from './drafts.ts';
import type { Mail, OpenedMessage } from './mail.ts';
import { onceEach, recipientField, replyRecipients } from './recipients.ts';
import type { OutgoingFile, SendMail } from './smtp.ts';
import { SendOnce } from './send-once.ts';
import { MailFolderStore } from './folder-store.ts';
import { MailStore, type StoredMessage } from './store.ts';

/** Fetches every file a message carries, for a forward. */
export type ForwardFiles = (id: number) => Promise<OutgoingFile[]>;

export interface MailOutboxOptions {
  db: WorkspaceDb;
  mail: Mail;
  send: SendMail;
  files: ForwardFiles;
  /** Kept new mail; a sent one's draft goes, unless someone was refused. */
  drafts?: Pick<MailDrafts, 'delete' | 'find' | 'save'>;
}

/** Newest messages whose senders can name a bare address. */
const KNOWN_SENDERS = 500;

/**
 * To, Cc and Bcc with each address once, the first field it is in winning.
 * Bare To and Cc addresses get a name from the message answered, then from
 * the newest senders in the mailbox. A forward is not filled from the
 * forwarded message, only from the mailbox.
 */
function recipientsOf(
  { to, cc, bcc }: Pick<MailNew, 'to' | 'cc' | 'bcc'>,
  mail: Mail,
  reply?: OpenedMessage,
) {
  const taken = new Set<string>();
  const once = (addresses: readonly string[]) =>
    onceEach(
      addresses.map((entry) => {
        const recipient = parseMailRecipient(entry);
        if (!recipient)
          throw new RpcError(
            'bad_request',
            'Check the mail address before sending.',
          );
        return recipient;
      }),
      taken,
    );
  const recipients = { to: once(to), cc: once(cc), bcc: once(bcc) };
  // Only fill names on the chosen mailboxes. The message being answered
  // takes precedence over the inbox contacts used by address suggestions.
  const missing = new Map<string, MailAddress>();
  for (const person of [...recipients.to, ...recipients.cc]) {
    if (!person.name) missing.set(person.address.toLowerCase(), person);
  }
  function fill({ name, address }: MailAddress) {
    if (!name) return;
    const key = address.toLowerCase();
    const person = missing.get(key);
    if (person) {
      person.name = name;
      missing.delete(key);
    }
  }
  if (reply) {
    const { replyTo, to, cc } = reply.thread;
    if (replyTo) fill(replyTo);
    fill(reply.row.from);
    to.forEach(fill);
    cc.forEach(fill);
  }
  if (missing.size) {
    // Only the newest senders, so a send never scans a whole mailbox.
    for (const sender of mail.senders(KNOWN_SENDERS)) {
      fill(sender);
      if (!missing.size) break;
    }
  }
  return recipients;
}

/** The fields as a draft keeps them: one comma-separated line each. */
const joined = ({
  to,
  cc,
  bcc,
}: {
  to: string[];
  cc: string[];
  bcc: string[];
}) => ({
  to: to.join(', '),
  cc: cc.join(', '),
  bcc: bcc.join(', '),
});

/** One line: a header can't hold a line break. */
export const oneLineSubject = (subject: string) =>
  subject.replace(/[\r\n]+/g, ' ').trim();

/**
 * What goes out: replies, replies to all and forwards of messages in the
 * inbox or Sent, and new mail. Drafts are kept with the message they
 * answer, with their kind and fields, until they go out. Nothing is sent
 * but by the user's press, to the addresses they gave, and a second press
 * while one is on its way sends nothing.
 */
export class MailOutbox {
  readonly #db: WorkspaceDb;
  readonly #store: MailStore;
  readonly #mail: Mail;
  readonly #send: SendMail;
  readonly #files: ForwardFiles;
  readonly #drafts: Pick<MailDrafts, 'delete' | 'find' | 'save'> | undefined;
  /** Messages whose reply or forward is going out. */
  readonly #sending = new Set<number>();
  /** A new mail is going out. */
  #sendingNew = false;
  readonly #folders: MailFolderStore;
  /** Sends by operation id: a retry never hands the mail over twice. */
  readonly #once = new SendOnce();

  constructor(options: MailOutboxOptions) {
    this.#db = options.db;
    this.#store = new MailStore(options.db);
    this.#folders = new MailFolderStore(options.db);
    this.#mail = options.mail;
    this.#send = options.send;
    this.#files = options.files;
    this.#drafts = options.drafts;
  }

  /**
   * The reply to a message as it stands: the saved draft with its kind and
   * fields, else a plain reply to the sender.
   */
  async current(id: number): Promise<MailReply> {
    const opened = await this.#mail.open(id);
    const head = opened.row.draftHead ?? this.#defaults('reply', opened);
    return this.#reply(opened.row, head, opened);
  }

  /** A reply of `kind`, its fields from the message's headers, keeping the saved text. */
  async reply(id: number, kind: MailReplyKind): Promise<MailReply> {
    const opened = await this.#mail.open(id);
    return this.#reply(opened.row, this.#defaults(kind, opened), opened);
  }

  /** Keeps the user's draft with its kind and fields, or drops it for null. */
  saveDraft(id: number, draft: string | null, head: MailReplyHead): void {
    if (!this.#store.find(id))
      throw new RpcError('bad_request', 'That message is no longer there.');
    this.#store.setDraft(id, draft, head);
  }

  /**
   * Sends the reply or forward through the account's SMTP server, to the
   * addresses given and nobody else. A forward carries the message's files.
   * `keepDraft` false sends without keeping the text as the message's
   * draft first, and leaves a draft written since alone, for scheduled
   * mail, which keeps its own copy. `sent` hears the moment the SMTP
   * server took it, before anything after that can fail, with the
   * addresses it refused. When it refused some and took the rest, the
   * reply is marked sent, and the text stays as the message's draft
   * addressed only to those it refused (unless `keepDraft` is false).
   */
  async send(
    asked: MailReplySend,
    {
      keepDraft = true,
      sent,
    }: { keepDraft?: boolean; sent?: (rejected: string[]) => void } = {},
  ): Promise<MailReplySent> {
    const { operationId, ...mail } = asked;
    return this.#once.run(operationId, [mail, keepDraft], () =>
      this.#sendOnce(asked, keepDraft, sent),
    );
  }

  async #sendOnce(
    asked: MailReplySend,
    keepDraft: boolean,
    sent: ((rejected: string[]) => void) | undefined,
  ): Promise<MailReplySent> {
    const { id } = asked;
    if (this.#sending.has(id))
      throw new RpcError('bad_request', 'That reply is already being sent.');
    this.#sending.add(id);
    try {
      return await this.#sendNow(asked, keepDraft, sent);
    } finally {
      this.#sending.delete(id);
    }
  }

  async #sendNow(
    { id, kind, text, ...fields }: MailReplySend,
    keepDraft: boolean,
    sent: ((rejected: string[]) => void) | undefined,
  ): Promise<MailReplySent> {
    const account = this.#mail.sender();
    // Keep what the user wrote even if sending fails.
    if (keepDraft)
      this.#store.setDraft(id, text, {
        kind,
        to: fields.to.join(', '),
        cc: fields.cc.join(', '),
        bcc: fields.bcc.join(', '),
      });
    const opened = await this.#mail.open(id);
    const { row, body, thread } = opened;
    const forward = kind === 'forward';
    const files = forward ? await this.#files(id) : [];
    const original = { ...row, ...body };
    const { rejected } = await this.#send({
      ...account,
      mail: {
        from: account.user,
        ...recipientsOf(fields, this.#mail, forward ? undefined : opened),
        subject: subjectFor(kind, row.subject),
        text: forward ? forwardText(text, original) : replyText(text, original),
        files,
        inReplyTo: forward ? undefined : thread.messageId,
        references: forward
          ? []
          : [
              ...thread.references,
              ...(thread.messageId ? [thread.messageId] : []),
            ],
      },
    });
    sent?.(rejected);
    const at = new Date().toISOString();
    // Some refused: it went to the others, so the retry keeps the text
    // and goes only to those who did not get it.
    const keep = keepDraft && rejected.length === 0;
    if (forward) this.#store.markForwarded(id, at, keep);
    else this.#store.markReplied(id, at, keep);
    if (keepDraft && rejected.length > 0) {
      try {
        this.#store.setDraft(id, text, {
          kind,
          ...joined(onlyRejected(fields, rejected)),
        });
      } catch {
        // The mail is out: the result below still names who it missed.
      }
    }
    this.#mail.notify();
    return { ...(await this.current(id)), rejected };
  }

  /** Freeze the same body and bounded set of files as an immediate forward. */
  async snapshot(id: number) {
    const { row, body } = await this.#mail.open(id);
    const files = await this.#files(id);
    return {
      original: forwardText('', { ...row, ...body }),
      names: files.map((file) => file.name),
      contents: files.map((file) => file.content.toString('base64')),
    };
  }

  /** A missing draft must never silently turn a forward into plain mail. */
  #forwardWhere(draftId: string | undefined, scheduledId: string | undefined) {
    if (!draftId && !scheduledId) return;
    return scheduledId
      ? eq(mailForwards.scheduledId, scheduledId)
      : eq(mailForwards.draftId, draftId!);
  }

  /** Only ids: the saved files can be large and are read when sending. */
  #isForward(draftId: string | undefined, scheduledId: string | undefined) {
    const where = this.#forwardWhere(draftId, scheduledId);
    return (
      where !== undefined &&
      this.#db
        .select({ id: mailForwards.id })
        .from(mailForwards)
        .where(where)
        .get() !== undefined
    );
  }

  #forward(draftId: string | undefined, scheduledId: string | undefined) {
    const where = this.#forwardWhere(draftId, scheduledId);
    return where && this.#db.select().from(mailForwards).where(where).get();
  }

  /**
   * Sends a new mail to the given addresses and nobody else, through the
   * account's SMTP server, and drops the draft it was written in.
   * `scheduled` mail is sent beside the new mail box's, never refused as
   * busy: its schedule makes sure it goes once.
   */
  async sendNew(
    asked: MailNew,
    { scheduled }: { scheduled?: string } = {},
  ): Promise<{ sentAt: string; rejected: string[] }> {
    const { operationId, ...mail } = asked;
    return this.#once.run(operationId, mail, () =>
      this.#sendNewOnce(asked, scheduled),
    );
  }

  async #sendNewOnce(
    { subject, text, draftId, forwarding, ...fields }: MailNew,
    scheduled: string | undefined,
  ) {
    const account = this.#mail.sender();
    if (this.#isForward(draftId, scheduled) !== Boolean(forwarding))
      throw new RpcError(
        'bad_request',
        'This forward changed. Open Drafts again before sending.',
      );
    if (this.#sendingNew && !scheduled)
      throw new RpcError('bad_request', 'That mail is already being sent.');
    const kept = this.#forward(draftId, scheduled);
    if (!scheduled) this.#sendingNew = true;
    let rejected: string[];
    try {
      ({ rejected } = await this.#send({
        ...account,
        mail: {
          from: account.user,
          ...recipientsOf(fields, this.#mail),
          subject: oneLineSubject(subject),
          text: kept
            ? (text.trimEnd() ? text.trimEnd() + '\n\n' : '') + kept.original
            : text,
          files: kept
            ? kept.names.map((name, i) => ({
                name,
                content: Buffer.from(kept.contents[i]!, 'base64'),
              }))
            : [],
          inReplyTo: undefined,
          references: [],
        },
      }));
    } finally {
      if (!scheduled) this.#sendingNew = false;
    }
    try {
      if (draftId !== undefined)
        this.#settleDraft(draftId, { ...fields, subject, text }, rejected);
    } catch {
      // The mail is out: a draft left behind must not let a retry send it again.
    }
    return { sentAt: new Date().toISOString(), rejected };
  }

  /**
   * A sent mail's draft goes. When the server refused some addresses the
   * draft stays, addressed only to them, so a retry never reaches those
   * who already have it.
   */
  #settleDraft(
    draftId: string,
    sent: Pick<MailNew, 'to' | 'cc' | 'bcc' | 'subject' | 'text'>,
    rejected: string[],
  ): void {
    if (rejected.length === 0) {
      this.#drafts?.delete(draftId);
      return;
    }
    const draft = this.#drafts?.find(draftId);
    if (!draft) return;
    const { subject, text } = sent;
    this.#drafts?.save(
      { subject, text, ...joined(onlyRejected(sent, rejected)) },
      { id: draftId, writtenBy: draft.writtenBy },
    );
  }

  /** A browsed folder the server marks as Sent counts as Sent. */
  #folderOrSent(folder: MailFolder): MailFolder {
    const id = folderIdOf(folder);
    return id !== undefined && this.#folders.find(id)?.role === 'sent'
      ? 'sent'
      : folder;
  }

  /** The fields a reply of `kind` starts with, from the message's headers. */
  #defaults(kind: MailReplyKind, opened: OpenedMessage): MailReplyHead {
    const { to, cc } = replyRecipients({
      kind,
      message: {
        folder: this.#folderOrSent(opened.row.folder),
        from: opened.row.from,
        thread: opened.thread,
        me: this.#mail.status().account?.user ?? '',
      },
    });
    return { kind, to: recipientField(to), cc: recipientField(cc), bcc: '' };
  }

  #reply(
    row: StoredMessage,
    head: MailReplyHead,
    { thread }: OpenedMessage,
  ): MailReply {
    const asked = thread.replyTo;
    return {
      ...head,
      subject: subjectFor(head.kind, row.subject),
      draft: row.draft,
      replyTo:
        asked && asked.address.toLowerCase() !== row.from.address.toLowerCase()
          ? asked
          : null,
      repliedAt: row.repliedAt,
      forwardedAt: row.forwardedAt,
    };
  }
}
