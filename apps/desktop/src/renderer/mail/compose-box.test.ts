// @vitest-environment happy-dom
import type { MailNew } from '@ariadne/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createComposeBox } from './compose-box.ts';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

type Sent = { sentAt: string; rejected: string[] };

function setUp(rejected: string[][]) {
  const sendNew = vi.fn<(sent: MailNew) => Promise<Sent>>(() =>
    Promise.resolve({
      sentAt: '2026-12-10T10:00:00.000Z',
      rejected: rejected.shift() ?? [],
    }),
  );
  const composed = vi.fn();
  const box = createComposeBox({
    sendNew,
    scheduleNew: () => Promise.reject(new Error('no')),
    saveNewDraft: (draft) =>
      Promise.resolve({
        ...draft,
        id: draft.id ?? '3c2a8f0e-0000-4000-8000-000000000001',
        writtenBy: null,
        updatedAt: '2026-12-10T10:00:00.000Z',
      }),
    deleteDraft: () => Promise.resolve(null),
    addresses: () => [],
    composed,
  });
  document.body.replaceChildren(box.element);
  const field = (id: string) =>
    box.element.querySelector<HTMLInputElement>(`#mail-compose-${id}`)!;
  const press = (name: string) =>
    [...box.element.querySelectorAll('button')]
      .find((b) => b.textContent === name && !b.hidden)
      ?.click();
  return { box, sendNew, composed, field, press };
}

describe('compose box, a mail the server took for only some', () => {
  beforeEach(() => document.body.replaceChildren());

  it('keeps the words and names only those refused, so a retry reaches nobody twice', async () => {
    const app = setUp([['bo@example.com']]);
    app.field('to').value = 'Ann Lee <ann@example.com>, Bo <bo@example.com>';
    app.box.element.querySelector('textarea')!.value = 'Hello';
    app.press('Send');
    app.press('Send now?');
    await flush();
    await flush();
    expect(app.field('to').value).toBe('Bo <bo@example.com>');
    expect(app.box.element.querySelector('textarea')?.value).toBe('Hello');
    expect(app.composed).not.toHaveBeenCalled();
    expect(app.box.element.textContent).toContain(
      'Not delivered to bo@example.com',
    );
    app.press('Send');
    app.press('Send now?');
    await flush();
    await flush();
    const [first, second] = app.sendNew.mock.calls.map(([sent]) => sent);
    expect(second).toMatchObject({ to: ['Bo <bo@example.com>'] });
    // The retry is a new send, not the first one asked again.
    expect(second?.operationId).not.toBe(first?.operationId);
    expect(app.composed).toHaveBeenCalledTimes(1);
  });
});
