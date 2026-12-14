import { describe, expect, it } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { RunQuery } from '../claude-code/claude-code.ts';
import { MAX_REPLY_CHARS, reply, ReplyText } from './reply.ts';

const streamed = (text: string) =>
  ({
    type: 'stream_event',
    event: {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    },
  }) as unknown as SDKMessage;

describe('asking Claude Code', () => {
  it('keeps the text and says so when it ends without a result', async () => {
    const query: RunQuery = () =>
      (async function* () {
        yield streamed('Half');
      })();
    const got = await reply({
      query,
      claudePath: '/claude',
      env: {},
      cwd: '/tmp',
      server: {} as McpServer,
      system: '',
      prompt: 'Hello',
      abort: new AbortController(),
      refOf: () => undefined,
      onText: () => {},
      onStep: () => {},
    });
    expect(got.text).toBe('Half');
    expect(got.error).toBe('Claude Code closed before finishing the reply.');
  });
});

describe('the text of a reply', () => {
  it('keeps what streamed until its final text replaces it', () => {
    const text = new ReplyText();
    text.stream('Half');
    text.stream('way');
    expect(text.value()).toBe('Halfway');
    text.confirm('Halfway there.');
    text.stream('Next');
    expect(text.value()).toBe('Halfway there.\n\nNext');
    text.confirm('Next part.');
    expect(text.value()).toBe('Halfway there.\n\nNext part.');
  });

  it('ignores a whitespace-only message', () => {
    const text = new ReplyText();
    text.confirm('First.');
    text.confirm('   \n');
    expect(text.value()).toBe('First.');
  });

  it('stops streaming at the limit, before and after a confirmed message', () => {
    const text = new ReplyText();
    text.stream('a'.repeat(MAX_REPLY_CHARS + 10));
    expect(text.value()).toHaveLength(MAX_REPLY_CHARS);
    text.confirm('b'.repeat(MAX_REPLY_CHARS - 5));
    text.stream('c'.repeat(100));
    expect(text.value()).toHaveLength(MAX_REPLY_CHARS);
    text.confirm('d'.repeat(100));
    expect(text.value()).toHaveLength(MAX_REPLY_CHARS);
  });
});
