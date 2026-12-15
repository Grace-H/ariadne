// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIP_LIMITS, type ClipLimits } from './clip-reader.ts';
import {
  parseArticle,
  readerFunction,
  readerScript,
  READER_LIMITS as limits,
} from './reader.ts';

function read(html: string, cap: Partial<ClipLimits> = {}) {
  document.body.innerHTML = html;
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- exercise the isolated script exactly as Electron does
  const make = new Function('return ' + readerFunction()) as () => (
    caps: unknown,
  ) => unknown;
  return parseArticle(make()({ ...limits, ...CLIP_LIMITS, ...cap }));
}
afterEach(() => document.body.replaceChildren());

describe('Reader view pictures', () => {
  const html = (n: number) =>
    '<article><p>Story</p>' + '<img alt="Map">'.repeat(n) + '</article>';
  function draws(encode: () => string) {
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', {
      configurable: true,
      get: () => 2000,
    });
    Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', {
      configurable: true,
      get: () => 1000,
    });
    Object.defineProperty(HTMLImageElement.prototype, 'complete', {
      configurable: true,
      get: () => true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: () => undefined,
      drawImage: () => undefined,
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      encode,
    );
  }
  afterEach(() => {
    vi.restoreAllMocks();
    for (const name of ['naturalWidth', 'naturalHeight', 'complete'])
      Reflect.deleteProperty(HTMLImageElement.prototype, name);
  });
  it('keeps the description when the browser refuses to read the pixels', () => {
    draws(() => {
      throw new DOMException('tainted', 'SecurityError');
    });
    expect(read(html(1)).blocks[1]).toEqual({
      kind: 'img',
      text: 'Map',
      jpeg: '',
    });
  });
  it('stops adding pixels once the picture budget is spent', () => {
    draws(() => 'data:image/jpeg;base64,AAAA');
    const jpegs = read(html(3), { imageChars: 9 } as never)
      .blocks.filter((item) => item.kind === 'img')
      .map((item) => item.kind === 'img' && item.jpeg);
    expect(jpegs).toEqual(['AAAA', 'AAAA']);
  });
});

describe('readerScript', () => {
  it('reads an article when evaluated as the page runs it', () => {
    document.body.innerHTML =
      '<article><h1>T</h1><p>' + 'word '.repeat(40) + '</p></article>';
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- as Electron evaluates it
    const result = parseArticle(new Function('return ' + readerScript())());
    expect(result.title).toBe('T');
    expect(result.blocks).toHaveLength(1);
  });
});

describe('Reader view', () => {
  it('keeps the longest article, byline and picture descriptions in reading order', () => {
    expect(
      read(`<article>Other</article><article>
      <h1>River walks</h1><a rel="author">Jo Reed</a>
      <nav>Menu</nav><p>Walk <b>east</b>.</p><img alt="Map">
      <aside>Offers</aside><p hidden>Secret</p><h2>Return</h2>
      <p>&lt;script&gt; is text.</p><form>Buy</form></article>`),
    ).toEqual({
      title: 'River walks',
      author: 'Jo Reed',
      truncated: false,
      blocks: [
        { kind: 'p', text: 'Walk east.' },
        { kind: 'img', text: 'Map', jpeg: '' },
        { kind: 'h2', text: 'Return' },
        { kind: 'p', text: '<script> is text.' },
      ],
    });
  });
  it('leaves navigation and search pages empty', () => {
    expect(
      read('<main><h1>Search</h1><form>Search</form><nav>Home</nav></main>')
        .blocks,
    ).toEqual([]);
  });
  it('caps individual text nodes, metadata and the number of pictures', () => {
    const result = read(
      '<article><h1>' +
        'x'.repeat(800) +
        '</h1><p>Story</p>' +
        '<img alt="Map">'.repeat(50) +
        '</article>',
    );
    expect(result.title).toHaveLength(500);
    expect(result.blocks).toHaveLength(21);
    expect(
      read('<article><p>abcdefghijk</p></article>', { chars: 5 }),
    ).toMatchObject({
      blocks: [{ kind: 'p', text: 'abcde' }],
      truncated: true,
    });
  });
  it.each([{ nodes: 3 }, { blocks: 1 }, { depth: 2 }])('stops at %o', (cap) => {
    const result = read(
      '<article><p>First</p><div><p>Second</p></div></article>',
      cap,
    );
    expect(result.truncated).toBe(true);
    expect(result.blocks).toEqual([{ kind: 'p', text: 'First' }]);
  });
  it('rejects unknown elements and oversized totals at the process boundary', () => {
    const result = read('<article>First</article>');
    expect(() =>
      parseArticle({ ...result, blocks: [{ kind: 'script', text: 'text' }] }),
    ).toThrow();
    expect(() =>
      parseArticle({
        ...result,
        blocks: Array(2).fill({ kind: 'p', text: 'a'.repeat(100000) }),
      }),
    ).toThrow();
  });
});
