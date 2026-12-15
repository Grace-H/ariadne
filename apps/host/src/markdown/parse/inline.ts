import * as Y from 'yjs';
import { chipFromLink } from '../chips.ts';
import { inlineMath } from '../math.ts';

/* Paragraphs and the inline Markdown inside them. */

type Marks = Record<string, unknown>;

/** Longest paragraph that gets inline formatting; longer ones stay plain. */
const MAX_FORMATTED = 5000;
/** Deepest nesting of marks inside marks. */
const MAX_INLINE_DEPTH = 8;

/** A paragraph from its source lines. A line ending in \ or two spaces breaks. */
export function paragraph(lines: string[]): Y.XmlElement {
  const element = new Y.XmlElement('paragraph');
  const children: (Y.XmlText | Y.XmlElement)[] = [];
  let current = '';
  lines.forEach((raw, index) => {
    const last = index === lines.length - 1;
    // endsWith, not a regex: `/ {2,}$/` backtracks for seconds on long runs.
    const hard = !last && (raw.endsWith('\\') || raw.endsWith('  '));
    const line = raw.trim().replace(/\\$/, last ? '\\' : '');
    current += line;
    if (hard) {
      if (current) children.push(...text(current));
      children.push(new Y.XmlElement('hardBreak'));
      current = '';
    } else if (!last) {
      current += ' ';
    }
  });
  if (current.trim()) children.push(...text(current.trim()));
  if (children.length > 0) element.insert(0, children);
  return element;
}

/** A piece of inline Markdown: text with marks, or a chip. */
type Piece = readonly [string, Marks] | Y.XmlElement;

/** Inline Markdown as text runs with marks, and links to other pages. */
export function text(markdown: string): (Y.XmlText | Y.XmlElement)[] {
  const out: (Y.XmlText | Y.XmlElement)[] = [];
  let run: Y.XmlText | undefined;
  let at = 0;
  for (const piece of pieces(markdown)) {
    if (piece instanceof Y.XmlElement) {
      out.push(piece);
      run = undefined;
      continue;
    }
    const [value, marks] = piece;
    if (!value) continue;
    if (!run) {
      run = new Y.XmlText();
      at = 0;
      out.push(run);
    }
    // Inserting into a detached XmlText is queued until it joins a document.
    run.insert(at, value, marks);
    at += value.length;
  }
  return out;
}

/**
 * Inline Markdown as one text run, for places that take text only (a
 * toggle's summary): links to pages and tasks keep just their label.
 */
export function plainRun(markdown: string): Y.XmlText {
  const run = new Y.XmlText();
  let at = 0;
  for (const piece of pieces(markdown)) {
    const [value, marks] =
      piece instanceof Y.XmlElement
        ? [String(piece.getAttribute('title') ?? ''), {}]
        : piece;
    if (!value) continue;
    run.insert(at, value, marks);
    at += value.length;
  }
  return run;
}

function pieces(markdown: string): Piece[] {
  const out: Piece[] = [];
  // Very long paragraphs skip formatting, which keeps parsing fast.
  if (markdown.length > MAX_FORMATTED) out.push([markdown, {}]);
  else parseInline({ source: markdown, marks: {}, out, depth: 0 });
  return out;
}

/*
 * Escapes, code, bold and italic together (`***`), bold, strike, highlight (`==`), italic (underscores only
 * between words), links with balanced parentheses and equations (`$x$` or
 * `$$x$$`: no space just inside the dollars, and one that starts with a
 * digit is not followed by one, so "$5 and $10" and "$5-$10" stay text). Each alternative
 * excludes its own closing character or is lazy up to it, and paragraphs are
 * capped above, so a hostile paragraph cannot make this run long.
 */
const INLINE =
  /\\([\\`*_~=[\]()#>+\-.!<|$^])|(`+)([^`][\s\S]*?)\2|\*\*\*([\s\S]+?)\*\*\*|\*\*([\s\S]+?)\*\*|~~([\s\S]+?)~~|==(?!=)((?:\\[\s\S]|[^\\])+?)==|\*([^*\s][^*]*?)\*|(?<![\p{L}\p{N}])_([^_\s][^_]*?)_(?![\p{L}\p{N}])|(!?)\[((?:\\[^\n]|[^\]\\\n]){0,500})\]\(((?:[^\s()]|\([^\s()]*\)){1,2000})\)|(\$\$?)(?!\d(?:\\[\s\S]|[^$\\])*\$+\d)((?:\\[\s\S]|[^\s$\\])(?:\\[\s\S]|[^$\\])*?)(?<!\s)\13/gu;

/** Inline Markdown in `source`, read with `marks` already on. */
interface Span {
  source: string;
  marks: Marks;
  out: Piece[];
  depth: number;
}

function parseInline(span: Span): void {
  const { source, marks, out } = span;
  if (span.depth > MAX_INLINE_DEPTH) {
    out.push([source, marks]);
    return;
  }
  let last = 0;
  for (const match of source.matchAll(INLINE)) {
    const index = match.index;
    if (index > last) out.push([source.slice(last, index), marks]);
    last = index + match[0].length;
    formatted(span, match);
  }
  if (last < source.length) out.push([source.slice(last), marks]);
}

/** The pieces for one match of INLINE. */
function formatted(span: Span, match: RegExpExecArray): void {
  const [
    ,
    escaped,
    ,
    code,
    both,
    bold,
    strike,
    marked,
    italic,
    italic2,
    image,
    label,
    href,
    ,
    latex,
  ] = match;
  const nested = (inner: string, more: Marks) => {
    parseInline({
      source: inner,
      marks: { ...span.marks, ...more },
      out: span.out,
      depth: span.depth + 1,
    });
  };
  if (escaped !== undefined) span.out.push([escaped, span.marks]);
  // An equation takes no marks: it is a node of its own in the line.
  else if (latex !== undefined) span.out.push(inlineMath(latex));
  // Code takes no other marks in the editor, links included.
  else if (code !== undefined) span.out.push([code, { code: {} }]);
  else if (both !== undefined) nested(both, { bold: {}, italic: {} });
  else if (bold !== undefined) nested(bold, { bold: {} });
  else if (strike !== undefined) nested(strike, { strike: {} });
  else if (marked !== undefined) nested(marked, { highlight: {} });
  else if (italic !== undefined || italic2 !== undefined)
    nested(italic ?? italic2!, { italic: {} });
  else if (label !== undefined && href !== undefined)
    linked(span, { label, href, image: image === '!' });
}

/**
 * A link: a chip for an Ariadne address, else the label as a link when the
 * address is safe. An image inside a line can't be placed there, so a remote
 * one reads as a link; the blocks that hold stored ones come from the parser.
 */
function linked(
  span: Span,
  { label, href, image }: { label: string; href: string; image: boolean },
): void {
  const chip = image ? undefined : chipFromLink(href, label);
  if (chip) {
    span.out.push(chip);
    return;
  }
  const safe = safeHref(href);
  parseInline({
    source: label,
    marks: { ...span.marks, ...(safe ? { link: { href: safe } } : {}) },
    out: span.out,
    depth: span.depth + 1,
  });
}

/** Only these links are kept; anything else stays as its text. */
function safeHref(href: string): string | undefined {
  try {
    const { protocol } = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(protocol) ? href : undefined;
  } catch {
    return undefined;
  }
}
