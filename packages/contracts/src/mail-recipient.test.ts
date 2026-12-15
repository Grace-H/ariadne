import { describe, expect, it } from 'vitest';
import {
  formatMailRecipient,
  onlyRejected,
  mailRecipientLabel,
  parseMailRecipient,
} from './mail-recipient.ts';

const address = 'ann@example.com';

describe('mail recipients', () => {
  it('reads a bare address, as older schedules hold them', () => {
    expect(parseMailRecipient(address)).toEqual({ name: '', address });
    expect(formatMailRecipient({ name: '', address })).toBe(address);
  });

  it('round-trips names, quoting the ones a separator could split', () => {
    for (const name of [
      'Ann Lee',
      'Lee, Ann',
      'Say "hi"',
      'Back\\slash',
      'Team; ops',
      'Ann <boss>',
      'Léa',
    ]) {
      const entry = formatMailRecipient({ name, address });
      expect(parseMailRecipient(entry)).toEqual({ name, address });
    }
    expect(formatMailRecipient({ name: 'Lee, Ann', address })).toBe(
      `"Lee, Ann" <${address}>`,
    );
  });

  it('drops an empty or blank name', () => {
    expect(formatMailRecipient({ name: '  ', address })).toBe(address);
    expect(parseMailRecipient(`"" <${address}>`)).toEqual({
      name: '',
      address,
    });
  });

  it('refuses what is not exactly one mailbox', () => {
    for (const entry of [
      `Ann <${address}> extra`,
      `Ann <${address}>, Bo <bo@example.com>`,
      `Ann, Bo <${address}>`,
      `"Ann <${address}>`,
      `Ann <not an address>`,
      'Ann',
      '',
    ])
      expect(parseMailRecipient(entry)).toBeUndefined();
  });

  it('labels an entry by its name, else its address, else as it is', () => {
    expect(mailRecipientLabel(`"Lee, Ann" <${address}>`)).toBe('Lee, Ann');
    expect(mailRecipientLabel(address)).toBe(address);
    expect(mailRecipientLabel('not an address')).toBe('not an address');
  });
});

describe('onlyRejected', () => {
  it('keeps the entries the server refused, case aside', () => {
    expect(
      onlyRejected(
        { to: ['Ann <ann@x.com>', 'Bo <BO@x.com>'], cc: [], bcc: ['cy@x.com'] },
        ['bo@x.com'],
      ),
    ).toEqual({ to: ['Bo <BO@x.com>'], cc: [], bcc: [] });
  });

  it('names the refused in To when none matches what was typed', () => {
    expect(
      onlyRejected({ to: ['ann@x.com'], cc: [], bcc: [] }, ['a@xn--y']),
    ).toEqual({
      to: ['a@xn--y'],
      cc: [],
      bcc: [],
    });
  });
});
