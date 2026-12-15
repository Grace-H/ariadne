import { z } from 'zod';
import {
  clipArticle,
  clipIsBlock,
  clipSkipped,
  CLIP_LIMITS,
} from './clip-reader.ts';

export const READER_LIMITS = {
  ...CLIP_LIMITS,
  pictures: 20,
  imageChars: 4_000_000,
  label: 500,
};
const block = z.discriminatedUnion('kind', [
  z.object({
    kind: z.enum(['p', 'h2', 'li', 'pre', 'figcaption']),
    text: z.string().max(READER_LIMITS.chars),
  }),
  z.object({
    kind: z.literal('img'),
    text: z.string().max(READER_LIMITS.label),
    jpeg: z
      .string()
      .max(READER_LIMITS.imageChars)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/),
  }),
]);
const article = z.object({
  title: z.string().max(READER_LIMITS.label),
  author: z.string().max(READER_LIMITS.label),
  blocks: z.array(block).max(READER_LIMITS.blocks),
  truncated: z.boolean(),
});
export type ReaderArticle = z.infer<typeof article>;

export function parseArticle(value: unknown): ReaderArticle {
  const result = article.parse(value);
  let chars = 0,
    pictures = 0,
    bytes = 0;
  for (const item of result.blocks) {
    if (item.kind === 'img') {
      pictures++;
      bytes += item.jpeg.length;
    } else chars += item.text.length;
  }
  if (
    chars > READER_LIMITS.chars ||
    pictures > READER_LIMITS.pictures ||
    bytes > READER_LIMITS.imageChars
  )
    throw new Error('Article exceeds reader limits.');
  return result;
}

// Runs in the tab's isolated world. Copy pixels the page can read, never
// issue a privileged request for a page-supplied URL from the app. Cost: it
// draws and JPEG-encodes on the tab's main thread, at most `pictures` images
// of at most 1200 px a side, so an image-heavy page may stall a moment while
// the article is read.
function picture(image: HTMLImageElement): string {
  const { naturalWidth: w, naturalHeight: h } = image;
  if (!w || !h || !image.complete) return '';
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1200 / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const pen = canvas.getContext('2d');
  if (!pen) return '';
  try {
    pen.fillStyle = 'white';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
  } catch {
    // A cross-origin image can taint the canvas. Keep its description.
    return '';
  }
}

// `skip`, `isBlock` and `pixels` are parameters only because this function
// is sent to the page as source text (`readerScript`), where nothing from
// this module's scope exists.
function extract(
  cap: typeof READER_LIMITS,
  root: Element | undefined,
  {
    skip,
    isBlock,
    pixels,
  }: {
    skip: typeof clipSkipped;
    isBlock: typeof clipIsBlock;
    pixels: typeof picture;
  },
): ReaderArticle {
  const result: ReaderArticle = {
    title: '',
    author: '',
    blocks: [],
    truncated: false,
  };
  if (!root) return result;
  const meta = (name: string) =>
    document
      .querySelector<HTMLMetaElement>(name)
      ?.content.slice(0, cap.label)
      .trim() ?? '';
  result.author = meta('meta[name="author" i]');
  let nodes = 0,
    chars = 0,
    pictures = 0,
    remaining = cap.imageChars;
  let text = '',
    prose = 0;
  const options = { article: true, pictures: true };
  type Kind = 'p' | 'h2' | 'li' | 'pre' | 'figcaption' | 'title' | 'author';
  function flush(kind: Kind) {
    const value = (kind === 'pre' ? text : text.replace(/\s+/g, ' ')).trim();
    text = '';
    if (!value) return;
    if (kind === 'title' && !result.title)
      result.title = value.slice(0, cap.label);
    else if (kind === 'author') result.author = value.slice(0, cap.label);
    else {
      if (kind === 'p' || kind === 'pre') prose += value.length;
      result.blocks.push({ kind: kind === 'title' ? 'h2' : kind, text: value });
    }
  }
  function kindOf(element: Element, inherited: Kind): Kind {
    if (
      element.matches('[rel~="author"], [itemprop="author"], .byline, .author')
    )
      return 'author';
    if (element.matches('h1')) return 'title';
    if (element.matches('h2,h3,h4,h5,h6')) return 'h2';
    if (element.matches('li')) return 'li';
    if (element.matches('pre')) return 'pre';
    if (element.matches('figcaption')) return 'figcaption';
    return inherited;
  }
  function addImage(image: HTMLImageElement) {
    if (++pictures > cap.pictures || !remaining) return;
    const jpeg = pixels(image);
    const alt = image.alt.slice(0, cap.label);
    if (jpeg.length > remaining || (!jpeg && !alt)) return;
    remaining -= jpeg.length;
    result.blocks.push({ kind: 'img', text: alt, jpeg });
  }
  function exhausted(depth: number) {
    return (
      ++nodes > cap.nodes ||
      depth > cap.depth ||
      result.blocks.length >= cap.blocks ||
      chars >= cap.chars
    );
  }
  function walk(node: Node, depth: number, kind: Kind): void {
    if (exhausted(depth)) {
      result.truncated = true;
      return;
    }
    if (node instanceof Text) {
      const piece = node.substringData(0, cap.chars - chars);
      text += piece;
      chars += piece.length;
      if (piece.length < node.length) result.truncated = true;
      return;
    }
    if (!(node instanceof Element) || skip(node, options)) return;
    const next = kindOf(node, kind);
    const boundary =
      isBlock(node) ||
      next !== kind ||
      node instanceof HTMLImageElement ||
      node.matches('br,td,th');
    if (boundary) flush(kind);
    if (result.blocks.length >= cap.blocks) {
      result.truncated = true;
      return;
    }
    if (node instanceof HTMLImageElement) addImage(node);
    else
      for (const child of node.childNodes) {
        walk(child, depth + 1, next);
        if (result.truncated) break;
      }
    if (boundary) flush(next);
  }
  walk(root, 0, 'p');
  flush('p');
  result.title ||=
    meta('meta[property="og:title"]') || document.title.slice(0, cap.label);
  // A navigation page with a heading and a few links isn't an article.
  if (!prose || (!root.matches('article') && prose < 120)) result.blocks = [];
  return result;
}

/**
 * The source of a function that takes the caps and reads the article. The
 * caps are an argument, never pasted into the source.
 */
export function readerFunction(): string {
  return `(cap) => (${String(extract)})(cap,(${String(clipArticle)})(cap),{skip:${String(clipSkipped)},isBlock:${String(clipIsBlock)},pixels:${String(picture)}})`;
}

/** The script that reads the article in the page, with this module's caps. */
export function readerScript(): string {
  return `(${readerFunction()})(${JSON.stringify(READER_LIMITS)})`;
}
