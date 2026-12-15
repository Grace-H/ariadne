import {
  mailRecipientLabel,
  MAX_MAIL_SCHEDULED,
  MAX_MAIL_FIELD_CHARS,
  MailScheduledKind,
  MailScheduledState,
  onlyRejected,
  type MailNew,
  type MailReplySend,
  type MailScheduled,
  type MailUnscheduled,
} from '@ariadne/contracts';
import { and, asc, count, eq, isNotNull, isNull, lte, ne } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { WorkspaceDb } from '../db/index.ts';
import { mailScheduled, mailForwards } from '../db/mail-schema.ts';
import { RpcError } from '../rpc.ts';
import { forwardSubject, replySubject } from './assist.ts';
import type { MailDrafts } from './drafts.ts';
import type { Mail } from './mail.ts';
import { oneLineSubject, type MailOutbox } from './outbox.ts';
import { laterTime } from './snoozes.ts';
import { MailStore, type StoredMessage } from './store.ts';

type ScheduledRow = typeof mailScheduled.$inferSelect;

/** Tries a scheduled mail gets by itself before it waits for the user. */
const MAX_TRIES = 3;
/** How long after a failed try the next one comes. */
const RETRY_MS = 5 * 60_000;
/** Sent later than this after its time, it went late: Ariadne was not running. */
const LATE_MS = 2 * 60_000;

/** What a scheduled mail that went out, or failed, by itself tells the app. */
export interface SentLater {
  subject: string;
  to: string;
  sendAt: string;
  late: boolean;
  error?: string;
  retrying?: boolean;
}

/** Addresses kept as a JSON array; a broken one reads as none. */
function addressesOf(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed)
      ? parsed.filter((each): each is string => typeof each === 'string')
      : [];
  } catch {
    // Written by this module as JSON; a broken one counts as none.
    return [];
  }
}

/** Words for the user about why sending failed. */
function failure(error: unknown): string {
  return error instanceof RpcError ? error.message : 'It could not be sent.';
}

/** Words for the user about who a partly delivered mail did not reach. */
function notDelivered(rejected: readonly string[]): string {
  return `Not delivered to ${rejected.join(', ')}. It went to everyone else. Send now tries only them.`;
}

const GONE = 'That scheduled mail was sent or taken off the schedule.';

/**
 * Mail the user wrote to go out later. Scheduling takes the text out of
 * the reply box or the new mail's draft and keeps it here with its
 * addresses, checked when the user pressed; each check sends what is due
 * while the account is unlocked, so mail due while Ariadne was closed goes
 * at its next start, said to be late. A failed try is tried again a few
 * times. Taking one off the schedule makes it a draft again, so nothing
 * written is lost; nothing here sends but what the user scheduled.
 */
export class MailSchedule {
  readonly #db: WorkspaceDb;
  readonly #store: MailStore;
  readonly #mail: Pick<Mail, 'canSend' | 'notify'>;
  readonly #outbox: Pick<MailOutbox, 'send' | 'sendNew' | 'snapshot'>;
  readonly #drafts: Pick<MailDrafts, 'save' | 'delete'>;
  readonly #now: () => Date;
  readonly #sentLater: (sent: SentLater) => void;
  /** A pass over due mail is running; another waits for it. */
  #passing: Promise<void> | undefined;

  constructor(options: {
    db: WorkspaceDb;
    mail: Pick<Mail, 'canSend' | 'notify'>;
    outbox: Pick<MailOutbox, 'send' | 'sendNew' | 'snapshot'>;
    drafts: Pick<MailDrafts, 'save' | 'delete'>;
    /** A scheduled mail went out, or failed, by itself. */
    sentLater: (sent: SentLater) => void;
    now?: () => Date;
  }) {
    this.#db = options.db;
    this.#store = new MailStore(options.db);
    this.#mail = options.mail;
    this.#outbox = options.outbox;
    this.#drafts = options.drafts;
    this.#sentLater = options.sentLater;
    this.#now = options.now ?? (() => new Date());
    // Ariadne stopped while these went out: they may have left, so they
    // wait for the user rather than go twice.
    this.#db
      .update(mailScheduled)
      .set({
        state: 'failed',
        nextTry: null,
        error:
          'Ariadne closed while this was being sent. Look in Sent before sending it again.',
      })
      .where(eq(mailScheduled.state, 'sending'))
      .run();
  }

  /** The scheduled mail, the one going out first first. */
  list(): MailScheduled[] {
    return this.#db
      .select()
      .from(mailScheduled)
      .orderBy(asc(mailScheduled.sendAt), asc(mailScheduled.createdAt))
      .all()
      .map((row) => this.#toScheduled(row));
  }

  /** Schedules a reply or forward; the message's draft moves in here. */
  async scheduleReply({
    mail: { id, kind, text, to, cc, bcc },
    sendAt,
  }: {
    mail: MailReplySend;
    sendAt: string;
  }): Promise<MailScheduled> {
    const at = laterTime(sendAt, this.#now(), 'send it');
    const message = this.#store.find(id);
    if (!message)
      throw new RpcError('bad_request', 'That message is no longer there.');
    const snapshot =
      kind === 'forward' ? await this.#outbox.snapshot(id) : undefined;
    if (snapshot) {
      const current = this.#store.find(id);
      if (
        current?.messageId !== message.messageId ||
        current.draft !== message.draft ||
        JSON.stringify(current.draftHead) !== JSON.stringify(message.draftHead)
      )
        throw new RpcError(
          'bad_request',
          'The message or draft changed. Open it again before scheduling.',
        );
    }
    const subject =
      kind === 'forward'
        ? forwardSubject(message.subject)
        : replySubject(message.subject);
    const row = this.#db.transaction(() => {
      const kept = this.#insert({
        kind,
        answers: id,
        answersHeader: message.messageId ?? '',
        to,
        cc,
        bcc,
        subject,
        text,
        sendAt: at,
      });
      if (snapshot)
        this.#db
          .insert(mailForwards)
          .values({ scheduledId: kept.id, ...snapshot })
          .run();
      this.#store.setDraft(id, null);
      return kept;
    });
    this.#mail.notify();
    return this.#toScheduled(row);
  }

  /** Schedules a new mail; the draft it was written in moves in here. */
  scheduleNew({
    mail: { to, cc, bcc, subject, text, draftId, forwarding },
    sendAt,
  }: {
    mail: MailNew;
    sendAt: string;
  }): MailScheduled {
    const at = laterTime(sendAt, this.#now(), 'send it');
    const row = this.#db.transaction(() => {
      const kept = this.#insert({
        kind: forwarding ? 'forward' : 'new',
        answers: null,
        answersHeader: '',
        to,
        cc,
        bcc,
        subject: oneLineSubject(subject),
        text,
        sendAt: at,
      });
      if (draftId !== undefined) {
        const moved = this.#db
          .update(mailForwards)
          .set({ draftId: null, scheduledId: kept.id })
          .where(eq(mailForwards.draftId, draftId))
          .run().changes;
        if (Boolean(moved) !== Boolean(forwarding))
          throw new RpcError(
            'bad_request',
            'This forward changed. Open Drafts again before scheduling.',
          );
        this.#drafts.delete(draftId);
      }
      return kept;
    });
    this.#mail.notify();
    return this.#toScheduled(row);
  }

  /**
   * Restore a reply in its original box only while that box is free.
   * A saved forward always follows its files into a separate draft.
   */
  unschedule(id: string): MailUnscheduled {
    const row = this.#row(id);
    if (row.state === 'sending')
      throw new RpcError('bad_request', 'It is being sent right now.');
    const to = addressesOf(row.to).join(', ');
    const cc = addressesOf(row.cc).join(', ');
    const bcc = addressesOf(row.bcc).join(', ');
    const kind = MailScheduledKind.safeParse(row.kind).data ?? 'new';
    const message = kind === 'new' ? undefined : this.#answered(row);
    const back: MailUnscheduled = this.#db.transaction(() => {
      const drop = () =>
        this.#db.delete(mailScheduled).where(eq(mailScheduled.id, id)).run();
      if (message?.draft === null && kind !== 'new' && !this.#hasForward(id)) {
        drop();
        this.#store.setDraft(message.id, row.text, { kind, to, cc, bcc });
        return { kind: 'reply' as const, id: message.id };
      }
      const draft = this.#drafts.save({
        to,
        cc,
        bcc,
        subject: row.subject.slice(0, MAX_MAIL_FIELD_CHARS),
        text: row.text,
      });
      this.#db
        .update(mailForwards)
        .set({ scheduledId: null, draftId: draft.id })
        .where(eq(mailForwards.scheduledId, id))
        .run();
      drop();
      return { kind: 'new' as const, id: draft.id };
    });
    this.#mail.notify();
    return back;
  }

  /** Sends a scheduled mail now, on the user's press; throws why it failed. */
  async sendNow(id: string): Promise<{ sentAt: string }> {
    // After a pass that is going out, so the two never race for the outbox.
    await this.#passing?.catch(() => undefined);
    const row = this.#claim(this.#row(id));
    if (!row) throw new RpcError('bad_request', 'It is being sent right now.');
    let rejected: string[];
    try {
      rejected = await this.#deliver(row);
    } catch (error) {
      this.#failed(row, error, false);
      throw error;
    }
    // The row already waits for them, as the mail it is now.
    if (rejected.length > 0)
      throw new RpcError('bad_request', notDelivered(rejected));
    return { sentAt: this.#now().toISOString() };
  }

  /**
   * Sends what is due, one after another, while the account can send. A
   * call while a pass runs gets that pass.
   */
  sendDue(): Promise<void> {
    this.#passing ??= this.#pass().finally(() => {
      this.#passing = undefined;
    });
    return this.#passing;
  }

  /** Settles once a pass that is running ends, so the host can close after it. */
  async close(): Promise<void> {
    await this.#passing?.catch(() => undefined);
  }

  async #pass(): Promise<void> {
    if (!this.#mail.canSend()) return;
    const now = this.#now().toISOString();
    const due = this.#db
      .select()
      .from(mailScheduled)
      .where(
        and(
          isNull(mailScheduled.heldFor),
          isNotNull(mailScheduled.nextTry),
          lte(mailScheduled.nextTry, now),
          ne(mailScheduled.state, 'sending'),
        ),
      )
      .orderBy(asc(mailScheduled.nextTry))
      .all();
    for (const found of due) {
      if (!this.#mail.canSend()) return;
      // Read again: the user may have sent or edited it meanwhile.
      const row = this.#claim(found, now);
      if (!row) continue;
      const sentAt = this.#now();
      const late = sentAt.getTime() - Date.parse(row.sendAt) > LATE_MS;
      const told = {
        subject: row.subject,
        to: addressesOf(row.to).map(mailRecipientLabel).join(', '),
        sendAt: row.sendAt,
        late,
      };
      try {
        const rejected = await this.#deliver(row);
        this.#sentLater(
          rejected.length > 0
            ? { ...told, error: notDelivered(rejected), retrying: false }
            : told,
        );
      } catch (error) {
        const retrying = this.#failed(row, error, true);
        this.#sentLater({ ...told, error: failure(error), retrying });
      }
    }
  }

  /**
   * Marks a row as going out, if it still waits (and is due by `dueBy`);
   * the row as it now stands, or undefined when another send took it.
   */
  #claim(row: ScheduledRow, dueBy?: string): ScheduledRow | undefined {
    const taken = this.#db
      .update(mailScheduled)
      .set({ state: 'sending', tries: row.tries + 1, error: null })
      .where(
        and(
          eq(mailScheduled.id, row.id),
          ne(mailScheduled.state, 'sending'),
          ...(dueBy === undefined
            ? []
            : [
                isNull(mailScheduled.heldFor),
                isNotNull(mailScheduled.nextTry),
                lte(mailScheduled.nextTry, dueBy),
              ]),
        ),
      )
      .returning()
      .all();
    if (taken[0]) this.#mail.notify();
    return taken[0];
  }

  /**
   * Sends it and drops it from the schedule as soon as the SMTP server
   * took it: what fails after that (marking its message replied) never
   * sends it again.
   */
  async #deliver(row: ScheduledRow): Promise<string[]> {
    const handed = { yes: false, rejected: [] as string[] };
    const sent = (rejected: string[]) => {
      handed.yes = true;
      handed.rejected = rejected;
      if (rejected.length === 0) {
        this.#db
          .delete(mailScheduled)
          .where(eq(mailScheduled.id, row.id))
          .run();
        return;
      }
      // The server took it for the others: what is left waits, addressed
      // only to those it refused, for the user to send again or edit.
      const only = onlyRejected(
        {
          to: addressesOf(row.to),
          cc: addressesOf(row.cc),
          bcc: addressesOf(row.bcc),
        },
        rejected,
      );
      this.#db
        .update(mailScheduled)
        .set({
          to: JSON.stringify(only.to),
          cc: JSON.stringify(only.cc),
          bcc: JSON.stringify(only.bcc),
          state: 'failed',
          error: notDelivered(rejected),
          nextTry: null,
        })
        .where(eq(mailScheduled.id, row.id))
        .run();
    };
    try {
      await this.#send(row, sent);
    } catch (error) {
      if (!handed.yes) throw error;
    }
    this.#mail.notify();
    return handed.rejected;
  }

  #hasForward(id: string): boolean {
    return !!this.#db
      .select({ id: mailForwards.id })
      .from(mailForwards)
      .where(eq(mailForwards.scheduledId, id))
      .get();
  }

  async #send(
    row: ScheduledRow,
    sent: (rejected: string[]) => void,
  ): Promise<void> {
    const to = addressesOf(row.to);
    const cc = addressesOf(row.cc);
    const bcc = addressesOf(row.bcc);
    const kind = MailScheduledKind.safeParse(row.kind).data ?? 'new';
    const forwarding = kind === 'forward' && this.#hasForward(row.id);
    if (kind === 'new' || forwarding) {
      const { rejected } = await this.#outbox.sendNew(
        { to, cc, bcc, subject: row.subject, text: row.text, forwarding },
        { scheduled: row.id },
      );
      sent(rejected);
      const answered = forwarding && this.#answered(row);
      if (answered)
        this.#store.markForwarded(
          answered.id,
          this.#now().toISOString(),
          false,
        );
    } else {
      const message = this.#answered(row);
      if (!message)
        throw new RpcError(
          'bad_request',
          'The message it answers is no longer in Ariadne. Edit it to send it as a new mail.',
        );
      await this.#outbox.send(
        { id: message.id, kind, to, cc, bcc, text: row.text },
        { keepDraft: false, sent },
      );
    }
  }

  /** Keeps why it failed; says whether a later check tries again. */
  #failed(row: ScheduledRow, error: unknown, retry: boolean): boolean {
    const retrying = retry && row.tries < MAX_TRIES;
    this.#db
      .update(mailScheduled)
      .set({
        state: 'failed',
        error: failure(error),
        nextTry: retrying
          ? new Date(this.#now().getTime() + RETRY_MS).toISOString()
          : null,
      })
      .where(eq(mailScheduled.id, row.id))
      .run();
    this.#mail.notify();
    return retrying;
  }

  /** The kept message an answer answers: by its row, else its Message-ID. */
  #answered(row: ScheduledRow): StoredMessage | undefined {
    const byRow =
      row.answers === null ? undefined : this.#store.find(row.answers);
    if (
      byRow &&
      byRow.folder !== 'sent' &&
      (row.answersHeader === '' || byRow.messageId === row.answersHeader)
    )
      return byRow;
    return row.answersHeader
      ? this.#store.findByMessageId(row.answersHeader)
      : undefined;
  }

  #insert(
    fields: Omit<
      ScheduledRow,
      | 'id'
      | 'to'
      | 'cc'
      | 'bcc'
      | 'state'
      | 'error'
      | 'nextTry'
      | 'tries'
      | 'heldFor'
      | 'createdAt'
    > & { to: string[]; cc: string[]; bcc: string[] },
  ): ScheduledRow {
    const kept =
      this.#db.select({ n: count() }).from(mailScheduled).get()?.n ?? 0;
    if (kept >= MAX_MAIL_SCHEDULED)
      throw new RpcError(
        'bad_request',
        `Ariadne keeps at most ${MAX_MAIL_SCHEDULED} scheduled mails. Send or cancel some first.`,
      );
    if (!this.#store.account())
      throw new RpcError(
        'bad_request',
        'Connect a mail account before scheduling.',
      );
    const row: ScheduledRow = {
      ...fields,
      id: randomUUID(),
      to: JSON.stringify(fields.to),
      cc: JSON.stringify(fields.cc),
      bcc: JSON.stringify(fields.bcc),
      state: 'waiting',
      error: null,
      nextTry: fields.sendAt,
      heldFor: null,
      tries: 0,
      createdAt: this.#now().toISOString(),
    };
    this.#db.insert(mailScheduled).values(row).run();
    return row;
  }

  #row(id: string): ScheduledRow {
    const row = this.#db
      .select()
      .from(mailScheduled)
      .where(eq(mailScheduled.id, id))
      .get();
    if (!row) throw new RpcError('bad_request', GONE);
    return row;
  }

  #toScheduled(row: ScheduledRow): MailScheduled {
    const kind = MailScheduledKind.safeParse(row.kind).data ?? 'new';
    const held = row.heldFor !== null && row.state !== 'sending';
    return {
      id: row.id,
      kind,
      answers: kind === 'new' ? null : (this.#answered(row)?.id ?? null),
      to: addressesOf(row.to),
      cc: addressesOf(row.cc),
      bcc: addressesOf(row.bcc),
      subject: row.subject,
      text: row.text,
      sendAt: row.sendAt,
      state: held
        ? 'failed'
        : (MailScheduledState.safeParse(row.state).data ?? 'failed'),
      error: held
        ? (row.error ??
          'The mail account was disconnected. Reconnect it to resume, or Edit, Cancel or Send now from the current account.')
        : row.error,
      retrying: !held && row.state === 'failed' && row.nextTry !== null,
    };
  }
}
