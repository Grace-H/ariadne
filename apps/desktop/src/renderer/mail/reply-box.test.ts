// @vitest-environment happy-dom
import type {
  MailMessage,
  MailReply,
  MailReplyKind,
  MailReplySend,
  MailReplySent,
} from '@ariadne/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mailMessage } from './mail-test-setup.ts';
import { createReplyBox, type ReplyActions } from './reply-box.ts';

const reply = (overrides: Partial<MailReply> = {}): MailReply => ({
  kind: 'reply',
  to: 'Ann Lee <ann@example.com>',
  cc: '',
  bcc: '',
  subject: 'Re: Lunch?',
  draft: null,
  replyTo: null,
  repliedAt: null,
  forwardedAt: null,
  ...overrides,
});

/** What the host gives for each kind of reply to the lunch message. */
const KINDS: Record<MailReplyKind, Partial<MailReply>> = {
  reply: {},
  replyAll: {
    kind: 'replyAll',
    to: 'Ann Lee <ann@example.com>, bo@example.com',
    cc: 'Cy <cy@example.com>',
  },
  forward: { kind: 'forward', to: '', subject: 'Fwd: Lunch?' },
};

const message = (
  overrides: Partial<MailReply> = {},
  fields: Partial<MailMessage> = {},
): MailMessage =>
  mailMessage(7, {
    subject: 'Lunch?',
    text: 'Friday?',
    reply: reply(overrides),
    ...fields,
  });

const flush = () => new Promise((resolve) => setTimeout(resolve));

/** What the host answers when a reply is scheduled. */
const scheduled = (asked: MailReplySend, sendAt: string) =>
  Promise.resolve({
    id: '00000000-0000-4000-8000-000000000001',
    kind: asked.kind,
    answers: asked.id,
    to: asked.to,
    cc: asked.cc,
    bcc: asked.bcc,
    subject: 'Re: Lunch?',
    text: asked.text,
    sendAt,
    state: 'waiting' as const,
    error: null,
    retrying: false,
  });

function setUp(
  overrides: Partial<MailReply> = {},
  actions: Partial<ReplyActions> = {},
  fields: Partial<MailMessage> = {},
) {
  const calls = {
    writeDraft: vi.fn(() =>
      Promise.resolve({ draft: 'Friday at noon works.' }),
    ),
    reply: vi.fn((_id: number, kind: MailReplyKind) =>
      Promise.resolve(reply(KINDS[kind])),
    ),
    saveDraft: vi.fn(() => Promise.resolve(null)),
    send: vi.fn(() =>
      Promise.resolve({
        ...reply({ repliedAt: '2026-12-10T10:00:00.000Z' }),
        rejected: [],
      }),
    ),
    scheduleReply: vi.fn(scheduled),
    addresses: () => [
      { name: 'Bo Berg', address: 'bo@example.com' },
      { name: 'Cy', address: 'cy@example.com' },
    ],
    ...actions,
  };
  const status = document.createElement('p');
  const closed = vi.fn();
  const box = createReplyBox(message(overrides, fields), {
    actions: calls,
    say: (words) => (status.textContent = words),
    statusId: 'reply-status',
    closed,
  });
  document.body.replaceChildren(box.element, status);
  const find = (text: string) =>
    [...document.querySelectorAll('button')].find(
      (b) => b.textContent === text && !b.hidden,
    );
  const input = (id: string) =>
    document.querySelector<HTMLInputElement>(`#mail-reply-${id}`);
  const text = () =>
    document.querySelector<HTMLTextAreaElement>('#mail-reply-text');
  const rowShown = (id: string) =>
    !input(id)?.closest<HTMLElement>('.mail-compose-row')?.hidden;
  const title = () =>
    document.querySelector('.mail-reply-title')?.textContent ?? '';
  return {
    box,
    calls,
    closed,
    find,
    input,
    text,
    rowShown,
    title,
    status: () => status.textContent,
  };
}

/** Presses Send twice, as the user must. */
function send(app: ReturnType<typeof setUp>): void {
  app.find('Send')?.click();
  app.find('Send now?')?.click();
}

describe('reply box', () => {
  beforeEach(() => document.body.replaceChildren());

  const signed = { signature: () => '\n\nSam\nhttps://example.com' };

  it.each(['reply', 'replyAll', 'forward'] as const)(
    'puts the cursor above the editable %s signature',
    async (kind) => {
      const app = setUp({}, signed);
      app.box.start(kind, true);
      await flush();
      const text = app.text()!;
      expect(text.selectionStart).toBe(0);
      expect(app.box.reply().draft).toBeNull();
      if (kind === 'forward') {
        expect(document.activeElement).toBe(app.input('to'));
        app.input('to')!.value = 'bo@example.com';
      }
      text.setRangeText('Hello');
      void app.box.flush();
      expect(app.box.reply().draft).toBe('Hello\n\nSam\nhttps://example.com');
      send(app);
      expect(app.calls.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind,
          text: 'Hello\n\nSam\nhttps://example.com',
        }),
      );
    },
  );

  it('does not send a reply that is only the signature', async () => {
    const app = setUp({}, signed);
    app.box.start('reply', true);
    await flush();
    send(app);
    expect(app.calls.send).not.toHaveBeenCalled();
    expect(app.status()).toBe('Write something to send first.');
  });

  it('leaves a saved reply without a signature alone', () => {
    const app = setUp({ draft: 'Just this' }, signed);
    app.box.start('reply', true);
    expect(app.text()?.value).toBe('Just this');
  });

  it('lets Draft reply write above a fresh signature without a replacement prompt', async () => {
    const app = setUp({}, signed);
    app.box.start('reply', true);
    app.box.writeDraft();
    await flush();
    expect(app.text()?.value).toBe(
      'Friday at noon works.\n\nSam\nhttps://example.com',
    );
  });

  it('stays out of the way until a reply starts, then opens on the text', async () => {
    const app = setUp();
    expect(app.box.element.hidden).toBe(true);
    app.box.start('reply', true);
    // The addresses come fresh from the host, as nothing was saved.
    expect(app.calls.reply).toHaveBeenCalledWith(7, 'reply');
    await flush();
    expect(app.box.element.hidden).toBe(false);
    expect(document.activeElement).toBe(app.text());
    expect(app.title()).toBe('Reply to Ann Lee');
    expect(app.input('to')?.value).toBe('Ann Lee <ann@example.com>');
    // Cc and Bcc wait behind their buttons while empty.
    expect(app.rowShown('cc')).toBe(false);
    expect(app.rowShown('bcc')).toBe(false);
  });

  it('keeps the shown kind when the host can’t give the new one', async () => {
    const app = setUp(
      { draft: 'Hi' },
      { reply: vi.fn(() => Promise.reject(new Error('Gone.'))) },
    );
    app.box.start('forward', true);
    await flush();
    expect(app.title()).toBe('Reply to Ann Lee');
    expect(app.status()).toBe('Gone.');
    expect(app.input('to')?.readOnly).toBe(false);
  });

  it('turns into a reply to all with the addresses the host gives, keeping the text', async () => {
    const app = setUp({ draft: 'See you' });
    app.box.start('replyAll', true);
    expect(app.input('to')?.readOnly).toBe(true);
    await flush();
    expect(app.title()).toBe('Reply all to Ann Lee’s message');
    expect(app.calls.reply).toHaveBeenCalledWith(7, 'replyAll');
    expect(app.input('to')?.value).toBe(
      'Ann Lee <ann@example.com>, bo@example.com',
    );
    expect(app.input('cc')?.value).toBe('Cy <cy@example.com>');
    expect(app.rowShown('cc')).toBe(true);
    expect(app.input('to')?.readOnly).toBe(false);
    expect(app.text()?.value).toBe('See you');
    expect(app.calls.saveDraft).toHaveBeenLastCalledWith(7, 'See you', {
      kind: 'replyAll',
      to: 'Ann Lee <ann@example.com>, bo@example.com',
      cc: 'Cy <cy@example.com>',
      bcc: '',
    });
  });

  it('forwards from an empty To, saying the files go along', async () => {
    const app = setUp(
      {},
      {},
      {
        attachments: [{ name: 'menu.pdf', size: 1200 }],
      },
    );
    app.box.start('forward', true);
    await flush();
    expect(app.title()).toBe('Forward Ann Lee’s message');
    expect(app.input('to')?.value).toBe('');
    expect(document.activeElement).toBe(app.input('to'));
    expect(document.body.textContent).toContain('Subject: Fwd: Lunch?');
    expect(document.body.textContent).toContain(
      'The message goes out below your words, with its files: menu.pdf.',
    );
    // The AI drafts replies, not forwards.
    expect(app.find('Draft reply')).toBeUndefined();
  });

  it('stays open for the addresses the server refused and sends the retry only to them', async () => {
    const sendMock = vi
      .fn<(asked: MailReplySend) => Promise<MailReplySent>>()
      .mockResolvedValueOnce({
        ...reply({ to: 'Bo <bo@example.com>', draft: 'Friday works.' }),
        rejected: ['bo@example.com'],
      })
      .mockResolvedValue({ ...reply(), rejected: [] });
    const app = setUp({ draft: 'Friday works.' }, { send: sendMock });
    app.box.start('reply', true);
    await flush();
    app.input('to')!.value = 'Ann Lee <ann@example.com>, Bo <bo@example.com>';
    send(app);
    await flush();
    expect(app.closed).not.toHaveBeenCalled();
    expect(app.input('to')?.value).toBe('Bo <bo@example.com>');
    expect(app.text()?.value).toBe('Friday works.');
    expect(app.status()).toContain('Not delivered to bo@example.com');
    send(app);
    await flush();
    expect(sendMock.mock.calls[1]?.[0].to).toEqual(['Bo <bo@example.com>']);
    // A new press of Send is a new send, not the first one asked again.
    expect(sendMock.mock.calls[1]?.[0].operationId).not.toBe(
      sendMock.mock.calls[0]?.[0].operationId,
    );
    expect(app.closed).toHaveBeenCalledTimes(1);
  });

  it('sends a forward without words to To, Cc and Bcc', async () => {
    const app = setUp(
      {},
      {
        send: vi.fn(() =>
          Promise.resolve({
            ...reply({ forwardedAt: '2026-12-10T10:00:00.000Z' }),
            rejected: [],
          }),
        ),
      },
    );
    app.box.start('forward', true);
    await flush();
    const to = app.input('to');
    if (!to) throw new Error('no To');
    to.value = 'Zed <zed@example.com>, ann@example.com';
    app.find('Bcc')?.click();
    expect(document.activeElement).toBe(app.input('bcc'));
    const bcc = app.input('bcc');
    if (bcc) bcc.value = 'me2@example.com';
    send(app);
    expect(app.calls.send).toHaveBeenCalledWith({
      id: 7,
      kind: 'forward',
      to: ['Zed <zed@example.com>', 'ann@example.com'],
      cc: [],
      bcc: ['me2@example.com'],
      text: '',
      operationId: expect.any(String),
    });
    await flush();
    expect(app.status()).toBe('Forwarded to zed@example.com and 2 more.');
    expect(app.closed).toHaveBeenCalled();
  });

  it('says what is wrong with an address, in its field', () => {
    const app = setUp({ draft: 'Hi' });
    app.box.start('reply', true);
    app.find('Cc')?.click();
    const cc = app.input('cc');
    if (cc) cc.value = 'bo@, cy@example.com';
    send(app);
    expect(app.calls.send).not.toHaveBeenCalled();
    expect(app.status()).toBe('This is not a mail address: bo@.');
    expect(document.activeElement).toBe(cc);
    expect(cc?.getAttribute('aria-invalid')).toBe('true');
    expect(cc?.getAttribute('aria-describedby')).toBe('reply-status');
  });

  it('wants words in a reply, and someone to send to', () => {
    const app = setUp();
    app.box.start('reply', true);
    send(app);
    expect(app.status()).toBe('Write something to send first.');
    const text = app.text();
    if (text) text.value = 'Hi';
    const to = app.input('to');
    if (to) to.value = '';
    send(app);
    expect(app.status()).toBe('Add an address to send to.');
    expect(document.activeElement).toBe(to);
    expect(app.calls.send).not.toHaveBeenCalled();
  });

  it('suggests past senders in Cc, not those already in To', async () => {
    const app = setUp();
    app.box.start('reply', true);
    await flush();
    app.find('Cc')?.click();
    const to = app.input('to');
    if (to) to.value = 'bo@example.com';
    const cc = app.input('cc');
    if (!cc) throw new Error('no Cc');
    cc.value = 'example';
    cc.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, 120));
    const shown = [
      ...document.querySelectorAll('#mail-reply-cc-suggestions li'),
    ].map((row) => row.textContent);
    expect(shown).toEqual(['Cycy@example.com']);
  });

  it('has the AI write a draft, which the user can then edit', async () => {
    let answer: (value: { draft: string }) => void = () => {};
    const app = setUp(
      {},
      {
        writeDraft: vi.fn(
          () => new Promise<{ draft: string }>((resolve) => (answer = resolve)),
        ),
      },
    );
    app.box.start('reply', false);
    const write = app.find('Draft reply');
    write?.click();
    expect(write?.getAttribute('aria-disabled')).toBe('true');
    expect(app.text()?.readOnly).toBe(true);
    expect(app.status()).toBe('Writing a draft…');
    answer({ draft: 'Friday at noon works.' });
    await flush();
    expect(app.text()?.value).toBe('Friday at noon works.');
    expect(app.text()?.readOnly).toBe(false);
    expect(write?.hasAttribute('aria-disabled')).toBe(false);
  });

  it('keeps edits made after another window discarded the focused draft', async () => {
    const app = setUp({ draft: 'Hi' });
    app.box.start('reply', true);
    const field = app.text();
    if (!field) throw new Error('Missing reply');
    app.box.follow(null);
    expect(app.closed).not.toHaveBeenCalled();
    field.value = 'Still writing';
    field.dispatchEvent(new Event('input'));
    field.blur();
    await flush();
    expect(app.closed).not.toHaveBeenCalled();
    expect(app.calls.saveDraft).toHaveBeenCalledWith(
      7,
      'Still writing',
      expect.anything(),
    );
  });

  it('ignores a discard that arrives while its own save is on the way', async () => {
    let answer: () => void = () => undefined;
    const app = setUp(
      { draft: 'Hi' },
      {
        saveDraft: vi.fn(
          () =>
            new Promise<null>((resolve) => {
              answer = () => resolve(null);
            }),
        ),
      },
    );
    app.box.start('reply', true);
    const field = app.text();
    if (!field) throw new Error('Missing reply');
    field.value = 'Typed after';
    field.dispatchEvent(new Event('input'));
    field.blur();
    expect(app.calls.saveDraft).toHaveBeenCalledTimes(1);
    app.box.follow(null);
    await flush();
    expect(app.closed).not.toHaveBeenCalled();
    expect(field.value).toBe('Typed after');
    answer();
    await flush();
    app.box.follow(null);
    await flush();
    expect(app.closed).toHaveBeenCalledTimes(1);
  });

  it('does not write its own older echo over a newer save', async () => {
    let answer: () => void = () => undefined;
    const app = setUp(
      { draft: 'Hi' },
      {
        saveDraft: vi.fn(
          () =>
            new Promise<null>((resolve) => {
              answer = () => resolve(null);
            }),
        ),
      },
    );
    app.box.start('reply', true);
    const field = app.text();
    if (!field) throw new Error('Missing reply');
    field.value = 'Second';
    field.dispatchEvent(new Event('input'));
    field.blur();
    // The echo of an earlier save, before the answer to the newer one.
    app.box.follow({
      kind: 'reply',
      to: 'ann@example.com',
      cc: '',
      bcc: '',
      subject: 'Re: Lunch?',
      draft: 'First',
    });
    await flush();
    field.focus();
    field.blur();
    await flush();
    expect(field.value).toBe('Second');
    answer();
  });

  it('saves within a second even while typing continues', () => {
    vi.useFakeTimers();
    try {
      const app = setUp({ draft: 'Hi' });
      const field = app.text();
      if (!field) throw new Error('Missing reply');
      for (let i = 0; i < 10; i++) {
        field.value += 'a';
        field.dispatchEvent(new Event('input'));
        vi.advanceTimersByTime(100);
      }
      expect(app.calls.saveDraft).toHaveBeenCalled();
      void app.box.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves the text with the kind and fields on blur and when the box goes', () => {
    const app = setUp({ draft: 'Hi Ann' });
    const text = app.text();
    if (!text) throw new Error('no field');
    text.value = 'Hi Ann, Friday works.';
    text.dispatchEvent(new Event('blur'));
    const head = {
      kind: 'reply',
      to: 'Ann Lee <ann@example.com>',
      cc: '',
      bcc: '',
    };
    expect(app.calls.saveDraft).toHaveBeenCalledWith(
      7,
      'Hi Ann, Friday works.',
      head,
    );
    const to = app.input('to');
    if (to) to.value = 'ann@example.com';
    void app.box.dispose();
    expect(app.calls.saveDraft).toHaveBeenLastCalledWith(
      7,
      'Hi Ann, Friday works.',
      { ...head, to: 'ann@example.com' },
    );
    expect(app.calls.saveDraft).toHaveBeenCalledTimes(2);
  });

  it('resolves a flush once the host holds the text, and saves unchanged text again after a failure (#1385)', async () => {
    let answer: (ok: boolean) => void = () => undefined;
    const saveDraft = vi.fn(
      () =>
        new Promise<null>((resolve, reject) => {
          answer = (ok) => (ok ? resolve(null) : reject(new Error('Away')));
        }),
    );
    const app = setUp({ draft: 'Hi' }, { saveDraft });
    const text = app.text()!;
    text.value = 'Hi Ann';
    text.dispatchEvent(new Event('input'));
    let flushed: boolean | undefined;
    const first = app.box.flush().then((saved) => (flushed = saved));
    expect(saveDraft).toHaveBeenCalledOnce();
    await flush();
    expect(flushed).toBeUndefined();
    answer(false);
    await first;
    expect(flushed).toBe(false);
    expect(app.status()).toContain('Away');

    const again = app.box.flush();
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft).toHaveBeenLastCalledWith(7, 'Hi Ann', {
      kind: 'reply',
      to: 'Ann Lee <ann@example.com>',
      cc: '',
      bcc: '',
    });
    answer(true);
    expect(await again).toBe(true);
    // Held now: nothing goes again.
    expect(await app.box.flush()).toBe(true);
    expect(saveDraft).toHaveBeenCalledTimes(2);
  });

  it('saves nothing on flush while the reply goes out', async () => {
    const app = setUp(
      { draft: 'Hi' },
      { send: vi.fn(() => new Promise<MailReplySent>(() => undefined)) },
    );
    app.text()!.value = 'Hi Ann';
    send(app);
    const saves = vi.mocked(app.calls.saveDraft).mock.calls.length;
    expect(await app.box.flush()).toBe(true);
    expect(app.calls.saveDraft).toHaveBeenCalledTimes(saves);
  });

  it('saves a recipient-only change on flush', async () => {
    const app = setUp({ draft: 'Hi' });
    app.input('cc')!.value = 'cy@example.com';
    expect(await app.box.flush()).toBe(true);
    expect(app.calls.saveDraft).toHaveBeenCalledWith(
      7,
      'Hi',
      expect.objectContaining({ cc: 'cy@example.com' }),
    );
  });

  it('says who wrote a draft an agent left, to check before sending', () => {
    setUp({ draft: 'Noon works.', writtenBy: 'Claude Code' });
    expect(document.body.textContent).toContain(
      'Written by Claude Code. Check who it goes to and read it through before you send it.',
    );
  });

  it('brings back a saved reply to all as it was left', () => {
    const app = setUp({
      kind: 'replyAll',
      to: 'ann@example.com',
      cc: '',
      bcc: 'boss@example.com',
      draft: 'Noted.',
    });
    app.box.start('replyAll', false);
    expect(app.calls.reply).not.toHaveBeenCalled();
    expect(app.input('bcc')?.value).toBe('boss@example.com');
    expect(app.rowShown('bcc')).toBe(true);
    expect(app.rowShown('cc')).toBe(false);
    expect(app.text()?.value).toBe('Noted.');
  });

  it('schedules the reply for a time picked under Send later, and closes', async () => {
    const scheduleReply = vi.fn(scheduled);
    const app = setUp({ draft: 'Friday works.' }, { scheduleReply });
    app.box.start('reply', true);
    app.find('Send later')?.click();
    const tomorrow = [
      ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ].find((item) => item.textContent?.startsWith('Tomorrow'));
    tomorrow?.click();
    await flush();
    const [asked, sendAt] = scheduleReply.mock.calls[0]!;
    expect(asked).toMatchObject({
      kind: 'reply',
      to: ['Ann Lee <ann@example.com>'],
      text: 'Friday works.',
    });
    const at = new Date(sendAt);
    expect(at.getHours()).toBe(9);
    expect(at.getTime()).toBeGreaterThan(Date.now());
    expect(app.status()).toMatch(
      /^Scheduled for tomorrow, .+ It waits under Scheduled/,
    );
    expect(app.closed).toHaveBeenCalledWith();
    expect(app.calls.send).not.toHaveBeenCalled();
  });

  it('keeps everything and says why when sending fails', async () => {
    const app = setUp(
      { draft: 'See you Friday.' },
      {
        send: vi.fn(() =>
          Promise.reject(new Error('smtp.example.com refused the password.')),
        ),
      },
    );
    app.box.start('reply', true);
    send(app);
    expect(app.input('to')?.readOnly).toBe(true);
    await flush();
    expect(app.status()).toBe('smtp.example.com refused the password.');
    expect(app.text()?.value).toBe('See you Friday.');
    expect(app.input('to')?.readOnly).toBe(false);
    expect(app.closed).not.toHaveBeenCalled();
    // Pressing Send again names the same send, so a retry of a mail whose
    // answer was lost never goes out twice.
    send(app);
    const [first, second] = vi
      .mocked(app.calls.send)
      .mock.calls.map(([asked]) => asked.operationId);
    expect(first).toEqual(expect.any(String));
    expect(second).toBe(first);
  });

  it('discards on a second press, dropping the draft', () => {
    const app = setUp({ draft: 'Never mind' });
    app.box.start('reply', true);
    app.find('Discard')?.click();
    expect(app.closed).not.toHaveBeenCalled();
    app.find('Discard?')?.click();
    expect(app.calls.saveDraft).toHaveBeenLastCalledWith(7, null, {
      kind: 'reply',
      to: '',
      cc: '',
      bcc: '',
    });
    expect(app.closed).toHaveBeenCalled();
  });

  it('drops answers that come back after the message closed', async () => {
    let answer: (value: { draft: string }) => void = () => {};
    const app = setUp(
      {},
      {
        writeDraft: vi.fn(
          () => new Promise<{ draft: string }>((resolve) => (answer = resolve)),
        ),
      },
    );
    app.box.start('reply', false);
    app.find('Draft reply')?.click();
    void app.box.dispose();
    answer({ draft: 'Late' });
    await flush();
    expect(app.text()?.value).toBe('');
  });

  it('asks before a new draft replaces what the user wrote', async () => {
    const app = setUp({ draft: 'My own words' });
    app.box.start('reply', false);
    app.find('Draft reply')?.click();
    expect(app.calls.writeDraft).not.toHaveBeenCalled();
    expect(app.status()).toMatch(/Press again/);
    app.find('Replace draft?')?.click();
    expect(app.calls.writeDraft).toHaveBeenCalledWith(7);
    await flush();
    expect(app.text()?.value).toBe('Friday at noon works.');
  });

  it('says when replies go somewhere other than the sender', () => {
    setUp({
      to: 'ann@elsewhere.example',
      replyTo: { name: 'Ann', address: 'ann@elsewhere.example' },
    });
    expect(document.body.textContent).toContain(
      'This message asks for replies to Ann <ann@elsewhere.example>, not to ann@example.com.',
    );
  });
});
