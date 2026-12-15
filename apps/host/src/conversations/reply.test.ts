import { describe, expect, it } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { RunQuery } from '../claude-code/claude-code.ts';
import { openDatabase } from '../db/index.ts';
import { UsageStore } from '../usage/store.ts';
import { MAX_REPLY_CHARS, reply, ReplyText, type Reply } from './reply.ts';
import { recordReplyUsage } from './reply-usage.ts';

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

describe('the tokens of a reply that ends early', () => {
  const told = (session = 's1', id = 'msg_1') =>
    ({
      type: 'assistant',
      session_id: session,
      parent_tool_use_id: null,
      message: {
        id,
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: 'Hello' }],
        usage: { input_tokens: 300, output_tokens: 40 },
      },
    }) as unknown as SDKMessage;
  const result = (input: number, output: number) =>
    ({
      type: 'result',
      subtype: 'success',
      is_error: false,
      session_id: 's1',
      result: 'Hello',
      modelUsage: {
        'claude-opus-5-5': { inputTokens: input, outputTokens: output },
      },
    }) as unknown as SDKMessage;

  const ask = (messages: SDKMessage[], end?: () => never) =>
    reply({
      query: () =>
        (async function* () {
          yield* messages;
          end?.();
        })(),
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
  const threw = () => {
    throw new Error('broke');
  };

  it('keeps what its messages told, as an unfinished turn', async () => {
    const closed = await ask([told()]);
    const broke = await ask([told()], threw);
    for (const got of [closed, broke]) {
      expect(got.error).toBeDefined();
      expect(got.usage).toMatchObject({
        cumulative: 'model',
        unfinished: true,
        sessionId: 's1',
        reports: [
          {
            model: 'claude-opus-5-5',
            tokens: { input: 300, output: 40 },
            reported: true,
          },
        ],
      });
    }
  });

  it('records a reply that finishes as its result counted it, nothing more', async () => {
    const got = await ask([told(), result(310, 45)]);
    expect(got.error).toBeUndefined();
    expect(got.usage?.unfinished).toBeUndefined();
    expect(got.usage?.reports[0]?.tokens).toMatchObject({
      input: 310,
      output: 45,
    });
  });

  it('says nothing when no message told of tokens', async () => {
    expect((await ask([])).usage).toBeUndefined();
  });

  it('never counts the same tokens twice, whether it is retried or counted later', async () => {
    const database = openDatabase(':memory:');
    try {
      const usage = new UsageStore(database.db, () => new Date());
      const keep = (got: Reply) =>
        recordReplyUsage(usage, got, {
          ai: { provider: 'claude' },
          conversationId: null,
          projectId: null,
          identityId: null,
        });
      const total = () =>
        database.db.$client
          .prepare(
            'SELECT sum(input) AS input, sum(output) AS output FROM usage_entries',
          )
          .get();
      keep(await ask([told()]));
      expect(total()).toMatchObject({ input: 300, output: 40 });
      // Retried: the same session spent more, and says so at the end.
      keep(await ask([told(), result(500, 70)]));
      expect(total()).toMatchObject({ input: 500, output: 70 });
    } finally {
      database.close();
    }
  });

  it('shows a page filling in while the model writes the call', async () => {
    const event = (e: object) =>
      ({ type: 'stream_event', event: e }) as unknown as SDKMessage;
    const query: RunQuery = () =>
      (async function* () {
        yield event({
          type: 'content_block_start',
          index: 0,
          content_block: {
            type: 'tool_use',
            name: 'mcp__ariadne__create_page',
          },
        });
        yield event({
          type: 'content_block_delta',
          index: 0,
          delta: {
            type: 'input_json_delta',
            partial_json: '{"title":"Trip","markdown":"Day one is",',
          },
        });
      })();
    const writing: { step: string; preview: string }[] = [];
    await reply({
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
      onWriting: (now) => writing.push(now),
    });
    expect(writing).toEqual([
      { step: 'Writing “Trip”… 3 words', preview: 'Day one is' },
    ]);
  });
});
