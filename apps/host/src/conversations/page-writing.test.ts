import { describe, expect, it } from 'vitest';
import { PageWritingStream, partialStrings } from './page-writing.ts';

const json = (markdown: string) =>
  JSON.stringify({ title: 'Story', markdown, parent_id: 'x' });

describe('reading a call that is cut off', () => {
  it('reads strings up to wherever the text stops', () => {
    const whole = json('One "two"\nthree é');
    for (let cut = 0; cut <= whole.length; cut++) {
      const got = partialStrings(whole.slice(0, cut), ['title', 'markdown']);
      expect('One "two"\nthree é'.startsWith(got['markdown'] ?? '')).toBe(true);
    }
    expect(partialStrings(whole, ['markdown'])['markdown']).toBe(
      'One "two"\nthree é',
    );
  });

  it('ignores a key that sits inside a value or a nested object', () => {
    const got = partialStrings(
      '{"note":"\\"markdown\\":\\"no\\"","x":{"markdown":"nested"},"markdown":"yes"',
      ['markdown'],
    );
    expect(got['markdown']).toBe('yes');
  });

  it('waits for the end of an escape instead of showing half of it', () => {
    expect(
      partialStrings('{"markdown":"a\\u00', ['markdown'])['markdown'],
    ).toBe('a');
    expect(partialStrings('{"markdown":"a\\', ['markdown'])['markdown']).toBe(
      'a',
    );
  });
});

describe('following a page being written', () => {
  const start = (name: string) => ({
    type: 'content_block_start',
    index: 1,
    content_block: { type: 'tool_use', name },
  });
  const delta = (partial_json: string) => ({
    type: 'content_block_delta',
    index: 1,
    delta: { type: 'input_json_delta', partial_json },
  });

  it('counts the words as they come, at most every so often', () => {
    let now = 1_000;
    const stream = new PageWritingStream(() => now);
    expect(stream.event(start('mcp__ariadne__create_page'))).toBeUndefined();
    expect(
      stream.event(delta('{"title":"Story","markdown":"Once')),
    ).toMatchObject({
      kind: 'create',
      title: 'Story',
      words: 1,
      preview: 'Once',
    });
    // Too soon after the last one.
    expect(stream.event(delta(' upon'))).toBeUndefined();
    now += 500;
    expect(stream.event(delta(' a time'))).toMatchObject({
      words: 4,
      preview: 'Once upon a time',
    });
  });

  it('shows only the tools that write a page, and no more once one ends', () => {
    const stream = new PageWritingStream(() => 0);
    stream.event(start('mcp__ariadne__read_page'));
    expect(stream.event(delta('{"markdown":"x"'))).toBeUndefined();
    stream.event(start('mcp__ariadne__append_to_page'));
    expect(stream.event(delta('{"id":"p1","markdown":"x'))).toMatchObject({
      kind: 'append',
      id: 'p1',
    });
    stream.event({ type: 'content_block_stop', index: 1 });
    expect(stream.event(delta('y'))).toBeUndefined();
  });

  it('keeps no more than the latest words and stops reading a huge call', () => {
    const stream = new PageWritingStream(() => 0);
    stream.event(start('create_page'));
    const got = stream.event(delta(`{"markdown":"${'word '.repeat(5_000)}`));
    expect(got?.words).toBe(5_000);
    expect(got?.preview.length).toBeLessThanOrEqual(800);
  });

  it('forgets a call a new message or another tool replaces at its index', () => {
    const stream = new PageWritingStream(() => 0);
    stream.event(start('create_page'));
    stream.event({ type: 'message_start' });
    expect(stream.event(delta('{"markdown":"x'))).toBeUndefined();
    stream.event(start('create_page'));
    stream.event(start('read_page'));
    expect(stream.event(delta('{"markdown":"x'))).toBeUndefined();
  });
});
