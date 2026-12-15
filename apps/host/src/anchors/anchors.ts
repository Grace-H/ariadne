import {
  ANCHOR_ATTRIBUTE,
  AnchorId,
  anchorText,
  INLINE_OBJECT,
  MAX_ANCHORS,
  newAnchorId,
  type AnchorChoice,
  type AnchorKind,
  type AnchorLabel,
} from '@ariadne/contracts';
import type * as Y from 'yjs';
import { textBlocks, type TextBlock } from '../backlinks/text-blocks.ts';
import { PageError } from '../page-rows.ts';

/**
 * Headings and paragraphs a link can point at, read from a page's document.
 * The editor numbers the same blocks the same way (`anchor-blocks.ts` in the
 * editor package): a heading is a block of kind `heading`, any other
 * paragraph with words one of kind `block`.
 */

/** A heading or paragraph with words, and where it sits among its kind. */
interface Spot {
  block: TextBlock;
  kind: AnchorKind;
  index: number;
  text: string;
}

/** A block's words, a chip as its title. */
function wordsOf(block: TextBlock): string {
  let out = '';
  for (let at = 0; at < block.text.length; at++) {
    const char = block.text[at]!;
    out += char === INLINE_OBJECT ? (block.items.get(at)?.text ?? '') : char;
  }
  return anchorText(out);
}

/** The block's id, or undefined when it has none. */
function idOf(block: TextBlock): string | undefined {
  const value: unknown = block.element.getAttribute(ANCHOR_ATTRIBUTE);
  return typeof value === 'string' && AnchorId.safeParse(value).success
    ? value
    : undefined;
}

/** Every heading and paragraph with words, in page order. */
function spots(doc: Y.Doc): Spot[] {
  const counts = { heading: 0, block: 0 };
  const found: Spot[] = [];
  for (const block of textBlocks(doc)) {
    const name = block.element.nodeName;
    if (name !== 'heading' && name !== 'paragraph') continue;
    const text = wordsOf(block);
    if (!text) continue;
    const kind: AnchorKind = name === 'heading' ? 'heading' : 'block';
    found.push({ block, kind, index: counts[kind]++, text });
  }
  return found;
}

function choice(spot: Spot): AnchorChoice {
  const level = Number(spot.block.element.getAttribute('level'));
  const anchor = idOf(spot.block);
  return {
    index: spot.index,
    kind: spot.kind,
    ...(spot.kind === 'heading' && level >= 1 && level <= 6 ? { level } : {}),
    text: spot.text,
    ...(anchor ? { anchor } : {}),
  };
}

/** The first `limit` headings (or paragraphs) whose words hold `query`. */
export function listAnchors(
  doc: Y.Doc,
  kind: AnchorKind,
  query: string,
  limit: number,
): AnchorChoice[] {
  const wanted = query.trim().toLocaleLowerCase();
  const out: AnchorChoice[] = [];
  for (const spot of spots(doc)) {
    if (spot.kind !== kind) continue;
    if (wanted && !spot.text.toLocaleLowerCase().includes(wanted)) continue;
    out.push(choice(spot));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Gives the block at `index` an id if it has none, and returns it. Refuses
 * when its words are not `text` any more: the page changed since it was listed.
 */
export function ensureAnchor(
  doc: Y.Doc,
  { kind, index, text }: { kind: AnchorKind; index: number; text: string },
): AnchorChoice & { anchor: string } {
  const all = spots(doc);
  const spot = all.find((s) => s.kind === kind && s.index === index);
  if (spot?.text !== text) {
    throw new PageError('That part of the page changed. Try again.');
  }
  let anchor = idOf(spot.block);
  if (!anchor) {
    const taken = new Set(all.map((s) => idOf(s.block)));
    do anchor = newAnchorId();
    while (taken.has(anchor));
    spot.block.element.setAttribute(ANCHOR_ATTRIBUTE, anchor);
  }
  return { ...choice(spot), anchor };
}

/** Every heading and paragraph that has an id, with its words now. */
export function anchorLabels(doc: Y.Doc): AnchorLabel[] {
  const labels: AnchorLabel[] = [];
  for (const spot of spots(doc)) {
    const anchor = idOf(spot.block);
    if (anchor) labels.push({ anchor, text: spot.text });
    if (labels.length >= MAX_ANCHORS) break;
  }
  return labels;
}
