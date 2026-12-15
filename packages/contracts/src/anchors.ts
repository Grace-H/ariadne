import { z } from 'zod';
import { PAGE_LINK_PREFIX, PageId } from './pages.ts';

/**
 * Anchors: a heading or a paragraph in a page that a link can point at. A
 * block gets an id (`blockId` in the page) the first time someone links to
 * it; the id stays with the block when it moves or its text changes.
 */

/** The block attribute that holds a block's anchor id. */
export const ANCHOR_ATTRIBUTE = 'blockId';

/** Most characters of a block's text an anchor shows. */
export const MAX_ANCHOR_TEXT_CHARS = 120;

/** Most anchors one lookup lists. */
export const MAX_ANCHORS = 500;

/** Letters and digits; long enough that two blocks never share one by chance. */
export const AnchorId = z.string().regex(/^[a-z0-9]{6,16}$/);
export type AnchorId = z.infer<typeof AnchorId>;

/** What a link points at in a page: a heading, or any other paragraph. */
export const AnchorKind = z.enum(['heading', 'block']);
export type AnchorKind = z.infer<typeof AnchorKind>;

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A new anchor id, random so that ids made in two windows never meet. */
export function newAnchorId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

/** A block's words as an anchor shows them: one line, cut short. */
export function anchorText(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > MAX_ANCHOR_TEXT_CHARS
    ? `${line.slice(0, MAX_ANCHOR_TEXT_CHARS - 1)}…`
    : line;
}

/** `ariadne:page/<id>` or, for a heading or block, `ariadne:page/<id>#<anchor>`. */
export function pageHref(pageId: string, anchor?: string): string {
  return `${PAGE_LINK_PREFIX}${pageId}${anchor ? `#${anchor}` : ''}`;
}

/** The page and anchor an `ariadne:page/` address points at, if it is one. */
export function parsePageHref(
  href: string,
): { pageId: string; anchor?: string } | undefined {
  if (!href.startsWith(PAGE_LINK_PREFIX)) return undefined;
  const [id, anchor, ...rest] = href.slice(PAGE_LINK_PREFIX.length).split('#');
  if (rest.length > 0 || !PageId.safeParse(id).success) return undefined;
  if (anchor === undefined) return { pageId: id! };
  // A made-up anchor still leaves a link to the page.
  return AnchorId.safeParse(anchor).success
    ? { pageId: id!, anchor }
    : { pageId: id! };
}

/** Separates a link's page title from its heading or block in a label. */
export const ANCHOR_LABEL_SEPARATOR = ' › ';

/** One heading or block a link could point at. */
export const AnchorChoice = z.object({
  /** Its place among the page's headings or blocks, for `anchors.ensure`. */
  index: z.number().int().min(0),
  kind: AnchorKind,
  /** A heading's level, 1 to 6. */
  level: z.number().int().min(1).max(6).optional(),
  text: z.string().max(MAX_ANCHOR_TEXT_CHARS),
  /** Its id once it has one. */
  anchor: AnchorId.optional(),
});
export type AnchorChoice = z.infer<typeof AnchorChoice>;

/** A heading or block that already has an id, with its words now. */
export const AnchorLabel = z.object({
  anchor: AnchorId,
  text: z.string().max(MAX_ANCHOR_TEXT_CHARS),
});
export type AnchorLabel = z.infer<typeof AnchorLabel>;

export const AnchorMethods = {
  /**
   * The headings of page `id`, or its other paragraphs, whose text holds
   * `query`, in page order: the first `limit`.
   */
  'anchors.list': {
    params: z.object({
      id: PageId,
      kind: AnchorKind,
      query: z.string().max(200).default(''),
      limit: z.number().int().min(1).max(MAX_ANCHORS).default(8),
    }),
    result: z.object({ anchors: z.array(AnchorChoice) }),
  },
  /**
   * Gives the heading or block at `index` (as `anchors.list` numbered it) an
   * id if it has none, and returns it. `text` must still be the block's
   * words, or the page changed since and this refuses.
   */
  'anchors.ensure': {
    params: z.object({
      id: PageId,
      kind: AnchorKind,
      index: z.number().int().min(0),
      text: z.string().max(MAX_ANCHOR_TEXT_CHARS),
    }),
    result: AnchorChoice.extend({ anchor: AnchorId }),
  },
  /** Every heading and block of page `id` that has an id, with its words now. */
  'anchors.labels': {
    params: z.object({ id: PageId }),
    result: z.object({ anchors: z.array(AnchorLabel).max(MAX_ANCHORS) }),
  },
} as const;
