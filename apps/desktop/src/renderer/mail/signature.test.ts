// @vitest-environment happy-dom
import type { MailStatus } from '@ariadne/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createComposeBox } from './compose-box.ts';
import { signatureSetting, signatureText } from './signature.ts';

const status = (signature?: string): MailStatus => ({
  account: null,
  state: 'ready',
  syncedAt: null,
  ...(signature ? { signature } : {}),
});

describe('signature setting', () => {
  afterEach(() => vi.useRealTimers());

  function setUp() {
    const save = vi.fn<(text: string) => Promise<null>>(() =>
      Promise.resolve(null),
    );
    const setting = signatureSetting({ save, onError: () => undefined });
    const input = setting.element.querySelector('textarea')!;
    const type = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    return { save, setting, input, type };
  }

  it('is off without an account, and shows what the host holds', () => {
    const { setting, input } = setUp();
    setting.show(status(), false);
    expect(input.disabled).toBe(true);
    setting.show(status('Sam\nhttps://example.com'), true);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe('Sam\nhttps://example.com');
  });

  it('keeps a pause in typing with the host, without trailing blanks', () => {
    vi.useFakeTimers();
    const { save, setting, input, type } = setUp();
    setting.show(status('Sam'), true);
    type('Sam\nhttps://example.org  ');
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(save).toHaveBeenCalledWith('Sam\nhttps://example.org');
    // Another window's change shows once the field is not being typed in.
    setting.show(status('Other'), true);
    expect(input.value).toBe('Other');
  });

  it('keeps what is typed before the view goes, and an empty one removes it', () => {
    const { save, setting, type } = setUp();
    setting.show(status('Sam'), true);
    type('');
    setting.hide();
    expect(save).toHaveBeenLastCalledWith('');
  });

  it('writes the blank line into the editable text of a new mail', () => {
    expect(signatureText(status('Sam'))).toBe('\n\nSam');
    expect(signatureText(status())).toBe('');
    expect(signatureText(undefined)).toBe('');
  });
});

describe('new mail signature', () => {
  it('fills an untouched new mail, never one with words or a recipient', () => {
    const box = createComposeBox({
      sendNew: () =>
        Promise.resolve({ sentAt: '2026-12-10T10:00:00.000Z', rejected: [] }),
      scheduleNew: () => Promise.reject(new Error('no')),
      saveNewDraft: () => Promise.reject(new Error('no')),
      deleteDraft: () => Promise.resolve(null),
      addresses: () => [],
      composed: () => undefined,
    });
    document.body.replaceChildren(box.element);
    const text = box.element.querySelector('textarea')!;
    box.prepare('\n\nSam');
    expect(text.value).toBe('\n\nSam');
    box.prepare('\n\nOther');
    expect(text.value).toBe('\n\nOther');
    text.value = 'Hello\n\nOther';
    box.prepare('\n\nThird');
    expect(text.value).toBe('Hello\n\nOther');
  });
});
