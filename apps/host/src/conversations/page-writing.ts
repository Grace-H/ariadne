/**
 * Reads a `create_page` or `append_to_page` call while the model is still
 * typing it, from Claude Code's `input_json_delta` stream events, so the
 * user sees the page fill in before the call lands. The text is untrusted
 * and may stop anywhere: the scan is one pass, and every size is capped.
 */

/** The write tools whose input is worth showing as it comes. */
const WRITE_TOOLS = new Set(['create_page', 'append_to_page']);

/** Most input kept per call, in characters; a longer call shows no more. */
const MAX_INPUT_CHARS = 400_000;
/** Most of the text sent to the view, in characters: its latest part. */
const MAX_PREVIEW_CHARS = 800;
/** Fewest milliseconds between two updates of one call. */
const MIN_GAP_MS = 120;

/** What the model has typed of one call so far. */
export interface PageWriting {
  /** The page's title when the call names one; otherwise its id's page. */
  title: string | undefined;
  /** The id of the page being added to, when the call has said. */
  id: string | undefined;
  /** Whether the call creates the page or adds to one. */
  kind: 'create' | 'append';
  words: number;
  /** The latest part of the Markdown typed. */
  preview: string;
}

/** The top-level string fields of a JSON object that may be cut anywhere. */
export function partialStrings(
  json: string,
  keys: readonly string[],
): Record<string, string> {
  const found: Record<string, string> = {};
  let i = json.indexOf('{') + 1;
  let depth = i > 0 ? 1 : 0;
  while (i > 0 && i < json.length && depth > 0) {
    const c = json[i]!;
    if (c === '"') {
      const text = readString(json, i + 1);
      i = text.end;
      const value = depth === 1 && text.closed ? valueOf(json, i) : undefined;
      if (value && keys.includes(text.value)) {
        found[text.value] = value.value;
        i = value.end;
      }
    } else {
      depth += c === '{' || c === '[' ? 1 : c === '}' || c === ']' ? -1 : 0;
      i++;
    }
  }
  return found;
}

/** The string value after a key that ends at `from`, if it is one. */
function valueOf(
  json: string,
  from: number,
): { value: string; end: number } | undefined {
  const colon = skipSpace(json, from);
  if (json[colon] !== ':') return undefined;
  const start = skipSpace(json, colon + 1);
  return json[start] === '"' ? readString(json, start + 1) : undefined;
}

function skipSpace(json: string, from: number): number {
  let i = from;
  while (i < json.length && /\s/.test(json[i]!)) i++;
  return i;
}

/** The string that starts at `from`, up to its closing quote or the end. */
function readString(
  json: string,
  from: number,
): { value: string; end: number; closed: boolean } {
  let value = '';
  let i = from;
  while (i < json.length) {
    const c = json[i]!;
    if (c === '"') return { value, end: i + 1, closed: true };
    if (c !== '\\') {
      value += c;
      i++;
      continue;
    }
    const next = json[i + 1];
    if (next === undefined) break;
    if (next === 'u') {
      const hex = json.slice(i + 2, i + 6);
      if (hex.length < 4) break;
      const code = /^[0-9a-fA-F]{4}$/.test(hex) ? parseInt(hex, 16) : 0xfffd;
      value += String.fromCharCode(code);
      i += 6;
    } else {
      value += ESCAPES[next] ?? next;
      i += 2;
    }
  }
  return { value, end: json.length, closed: false };
}

const ESCAPES: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  b: '\b',
  f: '\f',
};

const countWords = (text: string) => text.match(/\S+/g)?.length ?? 0;

interface Block {
  name: string;
  json: string;
  lastAt: number;
  lastWords: number;
}

/** The parts of a stream event that matter here. */
export interface StreamEvent {
  type: string;
  index?: number;
  content_block?: { type?: string; name?: string };
  delta?: { type?: string; partial_json?: string };
}

/** Follows the tool calls of one reply as their input streams in. */
export class PageWritingStream {
  readonly #blocks = new Map<number, Block>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /**
   * One stream event of the model's message. Returns what to show when a
   * page write has new words and enough time passed since the last update.
   */
  event(event: StreamEvent): PageWriting | undefined {
    if (event.type === 'message_start') this.#blocks.clear();
    const index = event.index;
    if (index === undefined) return undefined;
    if (event.type === 'content_block_start') {
      this.#blocks.delete(index);
      const name = event.content_block?.name?.replace(/^mcp__ariadne__/, '');
      if (event.content_block?.type === 'tool_use' && name) {
        if (WRITE_TOOLS.has(name))
          this.#blocks.set(index, {
            name,
            json: '',
            lastAt: -Infinity,
            lastWords: -1,
          });
      }
    } else if (event.type === 'content_block_stop') {
      this.#blocks.delete(index);
    } else if (event.delta?.type === 'input_json_delta') {
      return this.#input(this.#blocks.get(index), event.delta.partial_json);
    }
    return undefined;
  }

  #input(block: Block | undefined, more: string | undefined) {
    if (!block || !more || block.json.length >= MAX_INPUT_CHARS) return;
    block.json = (block.json + more).slice(0, MAX_INPUT_CHARS);
    const at = this.#now();
    return at - block.lastAt < MIN_GAP_MS
      ? undefined
      : this.#writing(block, at);
  }

  /** Where each call stands now, whatever the last update was. */
  #writing(block: Block, at: number): PageWriting | undefined {
    const fields = partialStrings(block.json, ['title', 'id', 'markdown']);
    const markdown = fields['markdown'] ?? '';
    const words = countWords(markdown);
    if (words === block.lastWords) return undefined;
    block.lastAt = at;
    block.lastWords = words;
    return {
      title: fields['title']?.trim() || undefined,
      id: fields['id']?.trim() || undefined,
      kind: block.name === 'create_page' ? 'create' : 'append',
      words,
      preview: markdown.slice(-MAX_PREVIEW_CHARS),
    };
  }
}
