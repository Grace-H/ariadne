import { claudeContent } from '../ai/picture-input.ts';
import type {
  CanUseTool,
  Options,
  SDKMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ConversationRef, ReplyToolsUsed, Told } from '@ariadne/contracts';
import { randomUUID } from 'node:crypto';
import {
  claudeErrorText,
  signInProblem,
  type RunQuery,
  SIGN_IN_ERRORS,
} from '../claude-code/claude-code.ts';
import { InputQueue } from '../claude-code/input-queue.ts';
import {
  PageWritingStream,
  type PageWriting,
  type StreamEvent,
} from './page-writing.ts';
import { ClaudeTurnUsage } from '../usage/claude-turn.ts';
import { claudeLimit, type LimitReport } from '../usage/limit-reports.ts';
import { claudeUsage, type UsageBatch } from '../usage/reports.ts';
import type { Picture } from './attachments.ts';
import {
  NOT_ALLOWED,
  ToolGate,
  toolStep,
  TOOLS,
  type ToolCall,
} from './tools.ts';

/** Longest reply kept, in characters. */
export const MAX_REPLY_CHARS = 50_000;

/**
 * Claude and Codex stream a message, then send its final text again.
 * Keep the unfinished part only until its replacement arrives.
 */
export class ReplyText {
  #complete = '';
  #pending = '';

  stream(delta: string): void {
    const room = MAX_REPLY_CHARS - this.#complete.length - this.#pending.length;
    if (room > 0) this.#pending += delta.slice(0, room);
  }

  confirm(text: string): void {
    this.#pending = '';
    this.#complete = this.#with(text);
  }

  value(): string {
    return this.#with(this.#pending);
  }

  #with(text: string): string {
    const words = text.trim();
    if (!words) return this.#complete;
    return (this.#complete ? this.#complete + '\n\n' + words : words).slice(
      0,
      MAX_REPLY_CHARS,
    );
  }
}

export interface ReplyRequest {
  query: RunQuery;
  claudePath: string;
  env: Record<string, string | undefined>;
  /** Where Claude Code starts; it gets no file tools, so it reads nothing there. */
  cwd: string;
  /** The workspace tools, made for this reply. */
  server: McpServer;
  system: string;
  prompt: string;
  /** Pictures that go with the prompt. */
  pictures?: readonly Picture[] | undefined;
  /** A Claude model; undefined for Claude Code's own default. */
  model?: string | undefined;
  /** The Memory pages, which the model may suggest additions to but not change. */
  memoryPageIds?: readonly string[] | undefined;
  abort: AbortController;
  /** Names the page or task a finished tool call read. */
  refOf(call: ToolCall): ConversationRef | undefined;
  onText(text: string): void;
  onStep(step: string): void;
  /** A page the model is still typing, as far as it has got. */
  onWriting?(writing: WritingNow): void;
  onTool?(call: ToolCall, failed: boolean): void;
}

/** A page write on its way, in words for the user. */
export interface WritingNow {
  step: string;
  preview: string;
}

export interface Reply {
  text: string;
  reads: ConversationRef[];
  tools?: ReplyToolsUsed;
  error: string | undefined;
  /** The tokens it spent, as the tool reported them; none when it said nothing. */
  usage?: ReplyUsage | undefined;
  /** The plan's usage windows the tool reported while it answered. */
  limits?: LimitReport[] | undefined;
  /** What it was told of the project and the user. */
  told?: Told | undefined;
}

/** A reply's tokens, in the tool's session they were counted in. */
export type ReplyUsage = UsageBatch & { sessionId: string | null };

/**
 * Asks Claude Code one question with the workspace tools and nothing else:
 * no file, shell or web tools, no user settings, and only Ariadne's own MCP
 * server. It reads freely and changes a few pages, tasks and artifacts at most.
 */
export async function reply(request: ReplyRequest): Promise<Reply> {
  const state = new ReplyState(request);
  const input = new InputQueue();
  input.push({
    type: 'user',
    message: {
      role: 'user',
      content: claudeContent(request.prompt, request.pictures),
    },
    parent_tool_use_id: null,
    uuid: randomUUID(),
    origin: { kind: 'human' },
  });
  const options: Options = {
    cwd: request.cwd,
    env: request.env,
    abortController: request.abort,
    pathToClaudeCodeExecutable: request.claudePath,
    systemPrompt: request.system,
    ...(request.model ? { model: request.model } : {}),
    tools: [],
    settingSources: [],
    strictMcpConfig: true,
    persistSession: false,
    includePartialMessages: true,
    maxTurns: TOOLS.maxTurns,
    mcpServers: {
      ariadne: { type: 'sdk', name: 'ariadne', instance: request.server },
    },
    // Every call goes through canUseTool: an allowedTools entry would skip it.
    disallowedTools: TOOLS.hidden.map(qualified),
    canUseTool: state.canUseTool,
  };
  try {
    for await (const message of request.query({ prompt: input, options })) {
      state.handle(message);
      if (message.type === 'result' || state.error !== undefined)
        return state.result();
    }
    if (!request.abort.signal.aborted) {
      state.error = 'Claude Code closed before finishing the reply.';
    }
  } catch (error) {
    if (!request.abort.signal.aborted && state.error === undefined)
      state.error = `Claude Code stopped: ${error instanceof Error ? error.message : String(error)}`;
  } finally {
    input.end();
    // Leave nothing running once the reply is read.
    request.abort.abort();
  }
  return state.result();
}

const qualified = (name: string) => `mcp__ariadne__${name}`;

/** What one reply has gathered so far from Claude Code's messages. */
class ReplyState {
  error: string | undefined;
  usage: ReplyUsage | undefined;
  /** What the replies told they spent, for a turn that ends unfinished. */
  readonly #spent = new ClaudeTurnUsage();
  #sessionId: string | null = null;
  /** The latest report of each window Claude Code sent. */
  readonly #limits = new Map<string, LimitReport>();
  readonly #request: ReplyRequest;
  readonly #text = new ReplyText();
  readonly #writing = new PageWritingStream();
  readonly #calls = new Map<string, ToolCall>();
  readonly #reads = new Map<string, ConversationRef>();
  /** Text streamed since the model's last message started. */
  #streamed = false;
  #wrote = false;

  readonly #gate: ToolGate;

  constructor(request: ReplyRequest) {
    this.#request = request;
    this.#gate = new ToolGate(request.memoryPageIds);
  }

  /** Allows what `ToolGate` allows of Ariadne's own tools; nothing else. */
  readonly canUseTool: CanUseTool = (tool, input, { mcpServer }) => {
    const name = tool.startsWith('mcp__ariadne__')
      ? tool.slice('mcp__ariadne__'.length)
      : undefined;
    // Older Claude Code sends no source; with strictMcpConfig and no
    // settings, Ariadne's own server is the only one there is.
    const ours = mcpServer === undefined || mcpServer.source === 'sdk';
    const refusal =
      name !== undefined && ours
        ? this.#gate.refusal(name, input)
        : NOT_ALLOWED;
    return Promise.resolve(
      refusal === undefined
        ? { behavior: 'allow' }
        : { behavior: 'deny', message: refusal },
    );
  };

  handle(message: SDKMessage): void {
    if (message.type === 'system' && message.subtype === 'init') {
      // Stop before the first request rather than bill an API account.
      this.error = signInProblem(message.apiKeySource);
    } else if (message.type === 'stream_event') {
      this.#stream(message);
    } else if (message.type === 'assistant') {
      this.#assistant(message);
    } else if (message.type === 'user') {
      this.#toolResults(message);
    } else if (message.type === 'rate_limit_event') {
      const limit = claudeLimit(message.rate_limit_info);
      if (limit) this.#limits.set(limit.window, limit);
    } else if (message.type === 'result') {
      this.usage = {
        ...claudeUsage(message.modelUsage),
        sessionId: message.session_id,
      };
      if (message.subtype !== 'success')
        this.error = message.errors.join('\n') || 'Claude Code failed.';
      else if (message.is_error)
        this.error = message.result || 'Claude Code failed.';
    }
  }

  result(): Reply {
    return {
      text: this.#text.value(),
      reads: [...this.#reads.values()],
      error: this.error,
      // A reply stopped or failed before Claude Code counted it spent
      // what its messages told: kept as it is, and never added twice.
      usage:
        this.usage ??
        (this.#spent.spent
          ? { ...this.#spent.unfinished(), sessionId: this.#sessionId }
          : undefined),
      limits: [...this.#limits.values()],
    };
  }

  #stream(message: Extract<SDKMessage, { type: 'stream_event' }>) {
    const event = message.event;
    const writing =
      this.#request.onWriting && !message.parent_tool_use_id
        ? this.#writing.event(event as StreamEvent)
        : undefined;
    if (writing) this.#request.onWriting?.(this.#writingNow(writing));
    if (event.type === 'message_start') {
      this.#streamed = false;
    } else if (
      event.type === 'content_block_delta' &&
      event.delta.type === 'text_delta' &&
      event.delta.text
    ) {
      // Text from a later step starts a new paragraph.
      const gap = this.#wrote && !this.#streamed ? '\n\n' : '';
      this.#streamed = true;
      this.#wrote = true;
      this.#text.stream(event.delta.text);
      this.#request.onText(gap + event.delta.text);
    }
  }

  /** The step and text to show for a page the model is typing. */
  #writingNow(writing: PageWriting): WritingNow {
    const title =
      writing.title ??
      (writing.id
        ? this.#request.refOf({
            name: 'read_page',
            input: { id: writing.id },
          })?.title
        : undefined);
    const words = `${writing.words} ${writing.words === 1 ? 'word' : 'words'}`;
    const verb = writing.kind === 'create' ? 'Writing' : 'Adding to';
    const name = title
      ? `“${title.replace(/\s+/g, ' ').slice(0, 80)}”`
      : 'a page';
    return {
      step: `${verb} ${name}… ${words}`,
      preview: writing.preview,
    };
  }

  #assistant(message: Extract<SDKMessage, { type: 'assistant' }>): void {
    if (message.parent_tool_use_id !== null) return;
    if (this.#spent.add(message.message))
      this.#sessionId = message.session_id || this.#sessionId;
    if (message.error) this.error = claudeErrorText(message.error);
    if (message.error && SIGN_IN_ERRORS.has(message.error)) {
      // Its text is the tool's own line about the error, meant for an
      // agent ("a retry won't help"): the user gets the error's words only,
      // and the line goes to the log (Settings › Diagnostics). Other errors
      // keep what the model wrote.
      const said = message.message.content
        .flatMap((block) => (block.type === 'text' ? [block.text] : []))
        .join(' ')
        .slice(0, 500);
      console.warn(`[assistant] Claude Code: ${message.error}: ${said}`);
      return;
    }
    for (const block of message.message.content) {
      if (block.type === 'text' && block.text.trim()) {
        this.#text.confirm(block.text);
      } else if (block.type === 'tool_use') {
        const call = {
          name: block.name.replace(/^mcp__ariadne__/, ''),
          input: block.input,
        };
        this.#calls.set(block.id, call);
        const step = toolStep(call);
        if (step) this.#request.onStep(step);
      }
    }
  }

  #toolResults(message: Extract<SDKMessage, { type: 'user' }>): void {
    if ('isReplay' in message) return;
    const content = message.message.content;
    if (!Array.isArray(content)) return;
    for (const block of content) {
      if (block.type !== 'tool_result') continue;
      const call = this.#calls.get(block.tool_use_id);
      if (!call) continue;
      this.#calls.delete(block.tool_use_id);
      this.#request.onTool?.(call, block.is_error === true);
      if (block.is_error) continue;
      const ref = this.#request.refOf(call);
      if (ref) this.#reads.set(`${ref.kind}:${ref.id}`, ref);
    }
  }
}
